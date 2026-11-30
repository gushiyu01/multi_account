package com.multichrome.android

import android.app.DownloadManager
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Message
import org.json.JSONArray
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.DownloadListener
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.webkit.WebViewCompat
import com.multichrome.android.browser.BrowserProfiles
import com.multichrome.android.browser.BrowserSessions
import com.multichrome.android.data.InputValidation

class BrowserActivity : ComponentActivity() {
    private data class Tab(val id: Int, val webView: WebView, var title: String, var savedUrl: String? = null)

    private lateinit var spaceId: String
    private lateinit var profileName: String
    private lateinit var tabStrip: LinearLayout
    private lateinit var pageHost: FrameLayout
    private lateinit var address: EditText
    private lateinit var status: TextView
    private lateinit var picker: ActivityResultLauncher<Intent>
    private val tabs = mutableListOf<Tab>()
    private var nextTabId = 1
    private var activeTabId = -1
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var tabsDestroyed = false
    private var restoringTabs = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        spaceId = intent.getStringExtra(EXTRA_SPACE_ID).orEmpty()
        try {
            spaceId = InputValidation.id(spaceId, "账号空间 ID")
        } catch (error: Exception) {
            Toast.makeText(this, error.message ?: "账号空间无效", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        if (!BrowserProfiles.isSupported()) {
            Toast.makeText(this, BrowserProfiles.UNSUPPORTED_MESSAGE, Toast.LENGTH_LONG).show()
            finish()
            return
        }
        profileName = BrowserProfiles.name(spaceId)
        picker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = pendingFileCallback
            pendingFileCallback = null
            if (callback != null) {
                val uris = if (result.resultCode == RESULT_OK) {
                    result.data?.let { data ->
                        data.clipData?.let { clip -> (0 until clip.itemCount).map { clip.getItemAt(it).uri }.toTypedArray() }
                            ?: data.data?.let { arrayOf(it) }
                    }
                } else null
                callback.onReceiveValue(uris)
            }
        }
        buildBrowserUi()
        BrowserSessions.register(this, spaceId)
        try {
            restoreSession(intent)
        } catch (error: Exception) {
            BrowserSessions.unregister(this, spaceId)
            Toast.makeText(this, error.message ?: BrowserProfiles.UNSUPPORTED_MESSAGE, Toast.LENGTH_LONG).show()
            finish()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val requestedSpace = intent.getStringExtra(EXTRA_SPACE_ID)
        if (requestedSpace != spaceId) return
        val url = intent.getStringExtra(EXTRA_URL)
        when (intent.getStringExtra(EXTRA_COMMAND)) {
            COMMAND_OPEN_TAB -> if (!url.isNullOrBlank()) addTab(url, makeActive = true)
            COMMAND_OPEN_SPACE -> if (tabs.isEmpty()) restoreSession(intent)
        }
    }

    override fun onResume() {
        super.onResume()
        currentTab()?.webView?.onResume()
        currentTab()?.webView?.resumeTimers()
    }

    override fun onPause() {
        currentTab()?.webView?.onPause()
        super.onPause()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val web = currentTab()?.webView
        if (web?.canGoBack() == true) web.goBack() else super.onBackPressed()
    }

    fun closeImmediately() {
        persistTabs()
        destroyTabs()
        finish()
    }

    override fun onDestroy() {
        persistTabs()
        destroyTabs()
        BrowserSessions.unregister(this, spaceId)
        super.onDestroy()
    }

    private fun buildBrowserUi() {
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        window.statusBarColor = Color.rgb(247, 248, 246)
        window.navigationBarColor = Color.rgb(247, 248, 246)
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
        }
        val toolbar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(6), dp(6), dp(6), dp(5))
            setBackgroundColor(Color.rgb(247, 248, 246))
        }
        toolbar.addView(actionButton("管理") { finish() }.apply {
            contentDescription = "返回 MultiChrome 管理界面"
        })
        toolbar.addView(actionButton("‹") { currentTab()?.webView?.let { if (it.canGoBack()) it.goBack() } })
        toolbar.addView(actionButton("›") { currentTab()?.webView?.let { if (it.canGoForward()) it.goForward() } })
        toolbar.addView(actionButton("↻") { currentTab()?.webView?.reload() })
        address = EditText(this).apply {
            setSingleLine(true)
            textSize = 14f
            hint = "https://example.com"
            imeOptions = EditorInfo.IME_ACTION_GO
            setPadding(dp(10), 0, dp(10), 0)
            setBackgroundColor(Color.WHITE)
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                    navigateFromAddress(); true
                } else false
            }
        }
        toolbar.addView(address, LinearLayout.LayoutParams(0, dp(42), 1f))
        toolbar.addView(actionButton("转到") { navigateFromAddress() })
        toolbar.addView(actionButton("＋") { addTab(null, makeActive = true) })
        root.addView(toolbar)

        val tabScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            setBackgroundColor(Color.rgb(247, 248, 246))
        }
        tabStrip = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(dp(6), 0, dp(6), dp(6)) }
        tabScroll.addView(tabStrip)
        root.addView(tabScroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)))

        pageHost = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
        root.addView(pageHost, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        status = TextView(this).apply {
            textSize = 11f
            setTextColor(Color.rgb(104, 122, 91))
            setPadding(dp(12), dp(8), dp(12), dp(8))
            text = "应用内浏览器 · 该空间的标签共享登录状态"
        }
        root.addView(status)
        setContentView(root)
    }

    private fun addTab(initialUrl: String?, makeActive: Boolean): WebView {
        val normalizedInitialUrl = initialUrl?.takeIf(String::isNotBlank)?.let(InputValidation::url)
        val webView = WebView(this)
        BrowserProfiles.attach(webView, spaceId)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
        }
        webView.setDownloadListener(DownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            download(url, userAgent, contentDisposition, mimeType)
        })
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = routeUrl(request.url)
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                tabs.firstOrNull { it.webView === view }?.savedUrl = url?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
                if (!restoringTabs) persistTabs()
                if (activeTabId == tabs.firstOrNull { it.webView === view }?.id) {
                    address.setText(url.orEmpty())
                    status.text = "正在加载…"
                }
            }
            override fun onPageFinished(view: WebView, url: String?) {
                val tab = tabs.firstOrNull { it.webView === view } ?: return
                tab.savedUrl = url?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
                if (!restoringTabs) persistTabs()
                if (tab.id == activeTabId) {
                    address.setText(url.orEmpty())
                    status.text = view.title?.takeIf(String::isNotBlank) ?: "页面已加载"
                    updateTabButtons()
                }
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) status.text = "网页加载失败：${error.description}"
            }
            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: android.net.http.SslError) {
                handler.cancel()
                Toast.makeText(this@BrowserActivity, "证书校验失败，已停止打开此页面。", Toast.LENGTH_LONG).show()
            }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                removeTab(view)
                Toast.makeText(this@BrowserActivity, "网页进程已退出，请重新打开该标签。", Toast.LENGTH_LONG).show()
                return true
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onReceivedTitle(view: WebView, title: String?) {
                val tab = tabs.firstOrNull { it.webView === view } ?: return
                tab.title = title?.takeIf(String::isNotBlank)?.take(40) ?: "新标签"
                renderTabs()
            }
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                if (activeTabId == tabs.firstOrNull { it.webView === view }?.id && newProgress < 100) {
                    status.text = "正在加载 $newProgress%"
                }
            }
            override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
                if (!isUserGesture || isFinishing) return false
                val popup = addTab(null, makeActive = true)
                val transport = resultMsg.obj as? WebView.WebViewTransport ?: run {
                    removeTab(popup)
                    return false
                }
                transport.webView = popup
                resultMsg.sendToTarget()
                return true
            }
            override fun onCloseWindow(window: WebView) { removeTab(window) }
            override fun onShowFileChooser(webView: WebView, filePathCallback: ValueCallback<Array<Uri>>, fileChooserParams: FileChooserParams): Boolean {
                if (pendingFileCallback != null) pendingFileCallback?.onReceiveValue(null)
                pendingFileCallback = filePathCallback
                return try {
                    picker.launch(fileChooserParams.createIntent())
                    true
                } catch (_: Exception) {
                    pendingFileCallback = null
                    filePathCallback.onReceiveValue(null)
                    false
                }
            }
        }
        val tab = Tab(nextTabId++, webView, "新标签", normalizedInitialUrl)
        tabs += tab
        pageHost.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (makeActive) activate(tab.id) else webView.visibility = View.GONE
        renderTabs()
        if (normalizedInitialUrl != null) webView.loadUrl(normalizedInitialUrl)
        if (!restoringTabs) persistTabs()
        return webView
    }

    private fun navigateFromAddress() {
        val url = try { InputValidation.url(address.text?.toString()) }
        catch (error: Exception) {
            address.error = error.message ?: "请输入有效网址"
            return
        }
        currentTab()?.webView?.loadUrl(url)
        address.clearFocus()
    }

    private fun routeUrl(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase()
        if (scheme == "http" || scheme == "https") return false
        if (scheme == "about" || scheme == "blob" || scheme == "data") return false
        if (scheme == "javascript" || scheme == "file" || scheme == "content") return true
        return try {
            val intent = if (scheme == "intent") Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME)
                else Intent(Intent.ACTION_VIEW, uri)
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (intent.resolveActivity(packageManager) != null) startActivity(intent)
            else Toast.makeText(this, "此链接没有可用的安卓应用。", Toast.LENGTH_SHORT).show()
            true
        } catch (_: Exception) {
            Toast.makeText(this, "无法打开此外部链接。", Toast.LENGTH_SHORT).show()
            true
        }
    }

    private fun download(url: String, userAgent: String?, contentDisposition: String?, mimeType: String?) {
        try {
            val request = DownloadManager.Request(Uri.parse(url)).apply {
                setTitle(URLUtil.guessFileName(url, contentDisposition, mimeType))
                setDescription(Uri.parse(url).host.orEmpty())
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setAllowedOverMetered(true)
                setAllowedOverRoaming(false)
                if (!userAgent.isNullOrBlank()) addRequestHeader("User-Agent", userAgent)
                currentTab()?.webView?.url?.let { addRequestHeader("Referer", it) }
            }
            (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            Toast.makeText(this, "已交给 Android 下载管理器。登录保护的文件可能需要在网页中再次下载。", Toast.LENGTH_LONG).show()
        } catch (_: Exception) {
            Toast.makeText(this, "无法开始下载。", Toast.LENGTH_LONG).show()
        }
    }

    private fun activate(id: Int) {
        val selected = tabs.firstOrNull { it.id == id } ?: return
        activeTabId = id
        tabs.forEach { it.webView.visibility = if (it.id == id) View.VISIBLE else View.GONE }
        address.setText(selected.webView.url.orEmpty())
        status.text = selected.webView.title?.takeIf(String::isNotBlank) ?: "应用内浏览器 · 独立账号空间"
        renderTabs()
    }

    private fun renderTabs() {
        if (!::tabStrip.isInitialized) return
        tabStrip.removeAllViews()
        tabs.forEach { tab ->
            val chip = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(10), 0, dp(6), 0)
                setBackgroundColor(if (tab.id == activeTabId) Color.WHITE else Color.rgb(237, 241, 232))
                setOnClickListener { activate(tab.id) }
            }
            val title = TextView(this).apply {
                text = tab.title.take(22)
                textSize = 12f
                setTextColor(Color.rgb(78, 100, 63))
                maxWidth = dp(150)
                maxLines = 1
            }
            chip.addView(title)
            val close = TextView(this).apply {
                text = "  ×"
                textSize = 16f
                setTextColor(Color.rgb(126, 144, 111))
                setPadding(dp(5), dp(4), dp(4), dp(4))
                setOnClickListener { removeTab(tab.webView) }
            }
            chip.addView(close)
            val params = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(34)).apply { marginEnd = dp(6) }
            tabStrip.addView(chip, params)
        }
    }

    private fun updateTabButtons() {
        val tab = currentTab() ?: return
        address.setText(tab.webView.url.orEmpty())
    }

    private fun removeTab(webView: WebView) {
        val index = tabs.indexOfFirst { it.webView === webView }
        if (index < 0) return
        val removed = tabs.removeAt(index)
        pageHost.removeView(removed.webView)
        removed.webView.stopLoading()
        removed.webView.webChromeClient = null
        removed.webView.webViewClient = WebViewClient()
        removed.webView.removeAllViews()
        removed.webView.destroy()
        if (tabs.isEmpty()) {
            persistTabs()
            finish()
            return
        }
        persistTabs()
        if (removed.id == activeTabId) activate(tabs[minOf(index, tabs.lastIndex)].id) else renderTabs()
    }

    private fun destroyTabs() {
        if (tabsDestroyed) return
        tabsDestroyed = true
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = null
        tabs.toList().forEach { tab ->
            if (::pageHost.isInitialized) pageHost.removeView(tab.webView)
            tab.webView.stopLoading()
            tab.webView.webChromeClient = null
            tab.webView.webViewClient = WebViewClient()
            tab.webView.removeAllViews()
            tab.webView.destroy()
        }
        tabs.clear()
    }

    private fun restoreSession(startIntent: Intent) {
        val savedUrls = loadSavedTabs()
        val command = startIntent.getStringExtra(EXTRA_COMMAND) ?: COMMAND_OPEN_SPACE
        val launchUrl = startIntent.getStringExtra(EXTRA_URL)
        restoringTabs = true
        try {
            savedUrls.forEachIndexed { index, url -> addTab(url, makeActive = index == savedUrls.lastIndex) }
            if (savedUrls.isEmpty()) addTab(launchUrl, makeActive = true)
            else if (command == COMMAND_OPEN_TAB && !launchUrl.isNullOrBlank()) addTab(launchUrl, makeActive = true)
        } finally {
            restoringTabs = false
        }
        persistTabs()
    }

    private fun loadSavedTabs(): List<String?> {
        val encoded = getSharedPreferences(TAB_PREFERENCES, MODE_PRIVATE).getString(profileName, null) ?: return emptyList()
        return try {
            val array = JSONArray(encoded)
            (0 until array.length()).map { index ->
                val value = array.optString(index, "")
                if (value.isBlank()) null else InputValidation.url(value)
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun persistTabs() {
        if (!::spaceId.isInitialized || restoringTabs) return
        val array = JSONArray()
        tabs.forEach { tab -> array.put(tab.savedUrl ?: "") }
        getSharedPreferences(TAB_PREFERENCES, MODE_PRIVATE).edit().putString(profileName, array.toString()).apply()
    }


    private fun currentTab(): Tab? = tabs.firstOrNull { it.id == activeTabId }
    private fun actionButton(label: String, action: () -> Unit) = Button(this).apply {
        text = label
        textSize = 12f
        isAllCaps = false
        minWidth = 0
        minimumWidth = 0
        minHeight = dp(38)
        minimumHeight = dp(38)
        setPadding(dp(8), 0, dp(8), 0)
        setOnClickListener { action() }
    }
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object {
        private const val TAB_PREFERENCES = "browser-tab-sessions"
        fun clearSavedTabs(context: android.content.Context, spaceId: String) {
            context.getSharedPreferences(TAB_PREFERENCES, MODE_PRIVATE).edit()
                .remove(BrowserProfiles.name(spaceId)).apply()
        }
        const val ACTION_BROWSER = "com.multichrome.android.BROWSER"
        const val EXTRA_SPACE_ID = "spaceId"
        const val EXTRA_URL = "url"
        const val EXTRA_COMMAND = "command"
        const val COMMAND_OPEN_SPACE = "open-space"
        const val COMMAND_OPEN_TAB = "open-tab"
        const val COMMAND_FOCUS = "focus"
    }
}
