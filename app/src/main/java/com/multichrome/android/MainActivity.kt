package com.multichrome.android

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.WebViewAssetLoader
import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.multichrome.android.browser.BrowserProfiles
import com.multichrome.android.browser.BrowserSessions
import com.multichrome.android.data.AppData
import com.multichrome.android.data.AppSnapshot
import com.multichrome.android.data.AppStore
import com.multichrome.android.data.BrowserCapability
import com.multichrome.android.data.ChromeInstallation
import com.multichrome.android.data.InputValidation
import com.multichrome.android.data.PortableConfiguration
import com.multichrome.android.data.PortableJson
import com.multichrome.android.data.SpaceRuntime
import com.multichrome.android.transfer.TransferCodec
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {
    private data class PendingPicker(val callId: String, val password: String, val isExport: Boolean)
    private data class PendingImport(val token: String, val data: PortableConfiguration, val expiresAt: Long, val baseHash: String)
    private data class BridgeAssembly(val method: String, val total: Int, val expiresAt: Long, val chunks: Array<String?>, var received: Int = 0, var bytes: Int = 0)

    private val gson = Gson()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private lateinit var store: AppStore
    private lateinit var adminWebView: WebView
    private lateinit var createDocument: ActivityResultLauncher<String>
    private lateinit var openDocument: ActivityResultLauncher<Array<String>>
    private var pendingPicker: PendingPicker? = null
    private var browserSupported = false
    private var webViewVersion = "未知"
    private val pendingImports = mutableMapOf<String, PendingImport>()
    private val bridgeChunkLock = Any()
    private val bridgeAssemblies = mutableMapOf<String, BridgeAssembly>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = AppStore(File(filesDir, "multichrome"))
        try {
            store.initialize()
            browserSupported = BrowserProfiles.isSupported()
            webViewVersion = WebView.getCurrentWebViewPackage()?.versionName ?: "未知"
        } catch (error: Exception) {
            showFatal(error.message ?: "无法读取 MultiChrome 数据。")
            return
        }
        createDocument = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
            handlePickerResult(uri)
        }
        openDocument = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            handlePickerResult(uri)
        }
        buildAdminWebView()
    }

    override fun onDestroy() {
        if (::adminWebView.isInitialized) {
            adminWebView.removeJavascriptInterface("NativeBridge")
            adminWebView.stopLoading()
            adminWebView.webChromeClient = null
            adminWebView.webViewClient = WebViewClient()
            adminWebView.removeAllViews()
            adminWebView.destroy()
        }
        ioExecutor.shutdownNow()
        super.onDestroy()
    }

    fun dispatchBridgeCall(callId: String, method: String, argsJson: String) {
        if (!Regex("^[0-9a-fA-F-]{36}$").matches(callId)) return
        mainHandler.post {
            try {
                require(argsJson.toByteArray(Charsets.UTF_8).size <= MAX_BRIDGE_ARGUMENT_BYTES) { "操作参数过大" }
                val args = JsonParser.parseString(argsJson).asJsonArray
                when (method) {
                    "exportConfiguration" -> beginPicker(callId, args, isExport = true)
                    "previewConfigurationImport" -> beginPicker(callId, args, isExport = false)
                    "openSpace", "openUrl", "focusSpace", "closeSpace", "deleteSpace" -> handleUiCall(callId, method, args)
                    else -> ioExecutor.execute { runBridgeCall(callId, method, args) }
                }
            } catch (error: Exception) {
                completeError(callId, error)
            }
        }
    }

    fun dispatchBridgeChunk(callId: String, method: String, index: Int, total: Int, chunk: String) {
        if (!Regex("^[0-9a-fA-F-]{36}$").matches(callId)) return
        try {
            require(method.length <= 80 && method.matches(Regex("^[a-zA-Z][a-zA-Z0-9]*$"))) { "安卓操作名称无效" }
            require(total in 1..MAX_BRIDGE_CHUNKS && index in 0 until total) { "操作参数分块无效" }
            require(chunk.length <= MAX_BRIDGE_CHUNK_CHARS) { "操作参数分块过大" }
            var completeJson: String? = null
            synchronized(bridgeChunkLock) {
                val now = System.currentTimeMillis()
                bridgeAssemblies.entries.removeAll { it.value.expiresAt < now }
                var assembly = bridgeAssemblies[callId]
                if (assembly == null) {
                    require(bridgeAssemblies.size < MAX_CONCURRENT_BRIDGE_ASSEMBLIES) { "同时处理的操作过多，请重试。" }
                    assembly = BridgeAssembly(method, total, now + BRIDGE_ASSEMBLY_TTL, arrayOfNulls(total))
                    bridgeAssemblies[callId] = assembly
                }
                require(assembly.method == method && assembly.total == total) { "操作参数分块不一致" }
                if (assembly.chunks[index] == null) {
                    val bytes = chunk.toByteArray(Charsets.UTF_8).size
                    require(bytes <= MAX_BRIDGE_CHUNK_BYTES && assembly.bytes + bytes <= MAX_BRIDGE_ARGUMENT_BYTES) { "操作参数过大" }
                    assembly.chunks[index] = chunk
                    assembly.received++
                    assembly.bytes += bytes
                }
                if (assembly.received == assembly.total) {
                    completeJson = assembly.chunks.joinToString(separator = "") { it.orEmpty() }
                    bridgeAssemblies.remove(callId)
                }
            }
            completeJson?.let { dispatchBridgeCall(callId, method, it) }
        } catch (error: Exception) {
            synchronized(bridgeChunkLock) { bridgeAssemblies.remove(callId) }
            completeError(callId, error)
        }
    }

    private fun runBridgeCall(callId: String, method: String, args: JsonArray) {
        try {
            val result: Any? = when (method) {
                "snapshot" -> snapshot()
                "createSpace" -> { store.createSpace(objectArg(args, 0)); snapshot() }
                "updateSpace" -> { store.updateSpace(stringArg(args, 0), objectArg(args, 1)); snapshot() }
                "createSite" -> { store.createSite(objectArg(args, 0)); snapshot() }
                "updateSite" -> { store.updateSite(stringArg(args, 0), objectArg(args, 1)); snapshot() }
                "deleteSite" -> { store.deleteSite(stringArg(args, 0)); snapshot() }
                "addAccount" -> { store.addAccount(objectArg(args, 0)); snapshot() }
                "updateAccount" -> { store.updateAccount(stringArg(args, 0), stringArg(args, 1)); snapshot() }
                "removeAccount" -> { store.removeAccount(stringArg(args, 0)); snapshot() }
                "addShortcut" -> { store.addShortcut(objectArg(args, 0)); snapshot() }
                "updateShortcut" -> { store.updateShortcut(stringArg(args, 0), objectArg(args, 1)); snapshot() }
                "removeShortcut" -> { store.removeShortcut(stringArg(args, 0)); snapshot() }
                "selectChrome" -> snapshot()
                "openPerformanceSettings", "openDataDirectory" -> null
                "applyConfigurationImport" -> applyImport(args)
                else -> throw IllegalArgumentException("不支持的安卓操作：$method")
            }
            complete(callId, result)
        } catch (error: Exception) {
            completeError(callId, error)
        }
    }

    private fun handleUiCall(callId: String, method: String, args: JsonArray) {
        try {
            val result: Any = when (method) {
                "openSpace" -> {
                    val id = InputValidation.id(stringArg(args, 0), "账号空间 ID")
                    require(store.getData().spaces.any { it.id == id }) { "账号空间不存在" }
                    requireBrowserSupport()
                    if (!BrowserSessions.focus(this, id)) {
                        val current = store.getData()
                        val url = current.shortcuts.firstOrNull { it.spaceId == id }?.url
                            ?: current.accounts.firstOrNull { it.spaceId == id }?.let { account -> current.sites.firstOrNull { it.id == account.siteId }?.url }
                        BrowserSessions.open(this, id, url, BrowserActivity.COMMAND_OPEN_SPACE)
                    }
                    snapshot()
                }
                "openUrl" -> {
                    val id = InputValidation.id(stringArg(args, 0), "账号空间 ID")
                    val url = InputValidation.url(stringArg(args, 1))
                    require(store.getData().spaces.any { it.id == id }) { "账号空间不存在" }
                    requireBrowserSupport()
                    BrowserSessions.open(this, id, url, BrowserActivity.COMMAND_OPEN_TAB)
                    snapshot()
                }
                "focusSpace" -> {
                    val id = InputValidation.id(stringArg(args, 0), "账号空间 ID")
                    require(store.getData().spaces.any { it.id == id }) { "账号空间不存在" }
                    val focused = BrowserSessions.focus(this, id)
                    mapOf("focused" to focused, "windowCount" to BrowserSessions.count(id))
                }
                "closeSpace" -> {
                    val id = InputValidation.id(stringArg(args, 0), "账号空间 ID")
                    require(store.getData().spaces.any { it.id == id }) { "账号空间不存在" }
                    BrowserSessions.closeSpace(this, id)
                    snapshot()
                }
                "deleteSpace" -> {
                    val id = InputValidation.id(stringArg(args, 0), "账号空间 ID")
                    require(store.getData().spaces.any { it.id == id }) { "账号空间不存在" }
                    BrowserSessions.closeSpace(this, id, preserveTabs = false)
                    if (browserSupported) BrowserProfiles.deleteProfile(id)
                    store.deleteSpace(id)
                    snapshot()
                }
                else -> throw IllegalArgumentException("不支持的安卓操作：$method")
            }
            complete(callId, result)
        } catch (error: Exception) {
            completeError(callId, error)
        }
    }

    private fun beginPicker(callId: String, args: JsonArray, isExport: Boolean) {
        if (pendingPicker != null) throw IllegalStateException("已有文件操作正在进行，请先完成或取消。")
        val password = stringArg(args, 0)
        TransferCodec.validatePassword(password)
        pendingPicker = PendingPicker(callId, password, isExport)
        try {
            if (isExport) {
                val defaultName = "MultiChrome-${java.time.LocalDate.now()}.multichrome"
                createDocument.launch(defaultName)
            } else {
                openDocument.launch(arrayOf("*/*"))
            }
        } catch (error: Exception) {
            pendingPicker = null
            throw error
        }
    }

    private fun handlePickerResult(uri: Uri?) {
        val pending = pendingPicker ?: return
        pendingPicker = null
        if (uri == null) {
            complete(pending.callId, if (pending.isExport) mapOf("canceled" to true) else null)
            return
        }
        if (::adminWebView.isInitialized && !isFinishing && !isDestroyed) {
            val callId = org.json.JSONObject.quote(pending.callId)
            adminWebView.evaluateJavascript("window.__multiChromeProcessingStarted?.($callId);", null)
        }
        ioExecutor.execute {
            try {
                if (pending.isExport) {
                    val bytes = TransferCodec.encode(store.exportConfiguration(), pending.password)
                    contentResolver.openOutputStream(uri, "w")?.use { it.write(bytes) }
                        ?: throw IllegalStateException("无法写入所选配置文件。")
                    complete(pending.callId, mapOf("canceled" to false, "filePath" to uri.toString()))
                } else {
                    val decoded = TransferCodec.decode(readLimited(uri), pending.password)
                    val validated = store.validatePortable(decoded.data)
                    val portable = PortableConfiguration(1, validated.sites, validated.spaces, validated.accounts, validated.shortcuts)
                    pendingImports.clear()
                    val token = UUID.randomUUID().toString()
                    pendingImports[token] = PendingImport(token, portable, System.currentTimeMillis() + IMPORT_TOKEN_TTL, configurationHash())
                    val payload = mapOf(
                        "token" to token,
                        "exportedAt" to decoded.exportedAt,
                        "counts" to mapOf("sites" to portable.sites.size, "spaces" to portable.spaces.size, "accounts" to portable.accounts.size, "shortcuts" to portable.shortcuts.size),
                        "data" to portable,
                    )
                    complete(pending.callId, payload)
                }
            } catch (error: Exception) {
                completeError(pending.callId, error)
            }
        }
    }

    private fun applyImport(args: JsonArray): Map<String, Any> {
        val token = stringArg(args, 0)
        val mode = stringArg(args, 1)
        require(mode == "keep-local" || mode == "use-imported") { "配置冲突处理方式无效" }
        val pending = pendingImports[token] ?: throw IllegalStateException("导入预览已失效，请重新选择配置文件。")
        require(System.currentTimeMillis() <= pending.expiresAt) { pendingImports.remove(token); "导入预览已过期，请重新选择配置文件。" }
        require(configurationHash() == pending.baseHash) { pendingImports.remove(token); "本机配置在预览后发生变化，请重新预览。" }
        require(args.size() >= 3 && args[2].isJsonObject) { "合并后的配置无效" }
        val merged = PortableJson.parsePortable(args[2])
        val validated = store.validatePortable(merged)
        verifyImportMerge(store.getData(), validated, mode)
        val importedSpaceIds = pending.data.spaces.map { it.id }.toSet()
        require(validated.spaces.map { it.id }.toSet().containsAll(importedSpaceIds)) { "合并结果未包含导入的账号空间" }
        val backupPath = store.applyImported(validated)
        pendingImports.remove(token)
        return mapOf("snapshot" to snapshot(), "backupPath" to backupPath)
    }

    private fun verifyImportMerge(current: AppData, merged: AppData, mode: String) {
        require(current.sites.all { local -> merged.sites.any { it.id == local.id } }) { "合并结果删除了本机网站空间" }
        require(current.spaces.all { local -> merged.spaces.any { it.id == local.id } }) { "合并结果删除了本机账号空间" }
        require(current.accounts.all { local -> merged.accounts.any { it.id == local.id } }) { "合并结果删除了本机账号入口" }
        require(current.shortcuts.all { local -> merged.shortcuts.any { it.id == local.id } }) { "合并结果删除了本机快捷网址" }
        current.spaces.forEach { local ->
            val next = merged.spaces.first { it.id == local.id }
            require(next.createdAt == local.createdAt) { "已有账号空间不能更换创建时间" }
        }
        current.accounts.forEach { local ->
            val next = merged.accounts.first { it.id == local.id }
            require(next.siteId == local.siteId && next.spaceId == local.spaceId) { "已有账号入口不能更换网站或账号空间" }
        }
        current.shortcuts.forEach { local ->
            val next = merged.shortcuts.first { it.id == local.id }
            require(next.spaceId == local.spaceId) { "已有快捷网址不能更换账号空间" }
        }
        if (mode == "keep-local") {
            require(current.sites.all { local -> merged.sites.first { it.id == local.id } == local }) { "保留本机模式不能修改本机网站空间" }
            require(current.spaces.all { local -> merged.spaces.first { it.id == local.id } == local }) { "保留本机模式不能修改本机账号空间" }
            require(current.accounts.all { local -> merged.accounts.first { it.id == local.id } == local }) { "保留本机模式不能修改本机账号入口" }
            require(current.shortcuts.all { local -> merged.shortcuts.first { it.id == local.id } == local }) { "保留本机模式不能修改本机快捷网址" }
        }
    }

    private fun configurationHash(): String {
        val bytes = gson.toJson(store.exportConfiguration()).toByteArray(Charsets.UTF_8)
        return MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    }

    private fun snapshot(): AppSnapshot {
        val current = store.getData()
        val supported = browserSupported
        val installation = ChromeInstallation("Android System WebView", webViewVersion)
        val runtime = current.spaces.map { space ->
            val count = BrowserSessions.count(space.id)
            if (!supported) SpaceRuntime(space.id, state = "error", error = BrowserProfiles.UNSUPPORTED_MESSAGE)
            else SpaceRuntime(space.id, windowCount = count, state = if (count > 0) "running" else "stopped")
        }
        val warnings = store.getWarnings().toMutableList()
        val capability = BrowserCapability(supported, if (supported) null else BrowserProfiles.UNSUPPORTED_MESSAGE)
        if (!supported) warnings += BrowserProfiles.UNSUPPORTED_MESSAGE
        return AppSnapshot(current, installation, runtime, store.directory(), warnings, "android", capability)
    }

    private fun requireBrowserSupport() {
        check(browserSupported) { BrowserProfiles.UNSUPPORTED_MESSAGE }
    }

    private fun buildAdminWebView() {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        adminWebView = WebView(this).apply {
            setBackgroundColor(Color.rgb(247, 248, 246))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                javaScriptCanOpenWindowsAutomatically = false
                setSupportMultipleWindows(false)
                mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
                safeBrowsingEnabled = true
            }
            removeJavascriptInterface("searchBoxJavaBridge_")
            removeJavascriptInterface("accessibility")
            removeJavascriptInterface("accessibilityTraversal")
            addJavascriptInterface(MultiChromeBridge(this@MainActivity), "NativeBridge")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = loader.shouldInterceptRequest(request.url)
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    request.url.host != ASSET_HOST || request.url.scheme != "https"
            }
        }
        setContentView(adminWebView)
        adminWebView.loadUrl(ADMIN_URL)
    }

    private fun showFatal(message: String) {
        val text = TextView(this).apply {
            this.text = "MultiChrome 暂时无法启动\n\n$message\n\n原有应用数据已保留。"
            textSize = 16f
            setTextColor(Color.rgb(70, 87, 59))
            setPadding(36, 36, 36, 36)
        }
        setContentView(text)
    }

    private fun complete(callId: String, result: Any?) = completePayload(callId, true, gson.toJson(result))

    private fun completeError(callId: String, error: Throwable) {
        val message = error.message?.take(500) ?: "安卓操作失败，请重试。"
        completePayload(callId, false, gson.toJson(mapOf("message" to message)))
    }

    private fun completePayload(callId: String, ok: Boolean, payload: String) {
        mainHandler.post {
            if (!::adminWebView.isInitialized || isFinishing) return@post
            if (payload.length <= MAX_BRIDGE_CHUNK_CHARS) {
                val script = "window.__multiChromeResolve(${org.json.JSONObject.quote(callId)},$ok,${org.json.JSONObject.quote(payload)});"
                adminWebView.evaluateJavascript(script, null)
                return@post
            }
            val chunks = splitForBridge(payload)
            fun send(index: Int) {
                if (!::adminWebView.isInitialized || isFinishing) return
                val script = "window.__multiChromeResolveChunk(${org.json.JSONObject.quote(callId)},$ok,$index,${chunks.size},${org.json.JSONObject.quote(chunks[index])});"
                adminWebView.evaluateJavascript(script) {
                    if (index + 1 < chunks.size) mainHandler.post { send(index + 1) }
                }
            }
            send(0)
        }
    }

    private fun splitForBridge(value: String): List<String> {
        val result = mutableListOf<String>()
        var start = 0
        while (start < value.length) {
            var end = minOf(start + MAX_BRIDGE_CHUNK_CHARS, value.length)
            if (end < value.length && Character.isHighSurrogate(value[end - 1])) end--
            result += value.substring(start, end)
            start = end
        }
        return result
    }

    private fun readLimited(uri: Uri): ByteArray {
        val output = ByteArrayOutputStream()
        contentResolver.openInputStream(uri)?.use { input ->
            val buffer = ByteArray(64 * 1024)
            var size = 0
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                size += count
                require(size <= MAX_TRANSFER_BYTES) { "配置文件超过 48 MB 上限。" }
                output.write(buffer, 0, count)
            }
        } ?: throw IllegalStateException("无法读取所选配置文件。")
        return output.toByteArray()
    }

    private fun objectArg(args: JsonArray, index: Int): JsonObject {
        require(args.size() > index && args[index].isJsonObject) { "参数格式无效" }
        return args[index].asJsonObject
    }

    private fun stringArg(args: JsonArray, index: Int): String {
        require(args.size() > index && args[index].isJsonPrimitive && args[index].asJsonPrimitive.isString) { "参数格式无效" }
        return args[index].asString
    }

    companion object {
        private const val ADMIN_URL = "https://appassets.androidplatform.net/assets/web/index.html"
        private const val ASSET_HOST = "appassets.androidplatform.net"
        private const val MAX_TRANSFER_BYTES = 48 * 1024 * 1024
        private const val MAX_BRIDGE_ARGUMENT_BYTES = 34 * 1024 * 1024
        private const val MAX_BRIDGE_CHUNK_CHARS = 160 * 1024
        private const val MAX_BRIDGE_CHUNK_BYTES = 512 * 1024
        private const val MAX_BRIDGE_CHUNKS = 256
        private const val MAX_CONCURRENT_BRIDGE_ASSEMBLIES = 2
        private const val BRIDGE_ASSEMBLY_TTL = 120_000L
        private const val IMPORT_TOKEN_TTL = 5 * 60 * 1000L
    }
}
