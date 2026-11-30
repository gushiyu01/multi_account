package com.multichrome.android.data

import android.content.Context
import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonNull
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.File
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.time.Instant
import java.util.Locale
import java.util.UUID

class AppStore(context: Context) {
    private val root = File(context.filesDir, "multichrome")
    private val storeFile = File(root, "store.json")
    private val backupFile = File(root, "store.json.bak")
    private val gson = Gson()
    private var data: AppData? = null
    private val warnings = mutableListOf<String>()

    @Synchronized
    fun initialize(): AppData {
        if (data != null) return data!!
        root.mkdirs()
        val loaded = read(storeFile) ?: read(backupFile)
        if (loaded != null) {
            data = validate(loaded)
            if (!storeFile.exists()) warnings += "主存储文件缺失，已读取备份；下次保存将恢复主文件。"
            return data!!
        }
        if (storeFile.exists() || backupFile.exists()) {
            throw IllegalStateException("无法读取账号数据；损坏文件已保留在应用数据目录中。")
        }
        val initial = defaultData()
        persist(initial, AppData())
        data = initial
        return initial
    }

    @Synchronized
    fun getData(): AppData = data?.let(::copy) ?: initialize()

    @Synchronized
    fun getWarnings(): List<String> = warnings.toList()

    fun directory(): String = root.absolutePath

    @Synchronized
    fun createSpace(input: JsonObject): AppData {
        requireKeys(input, "name", "note", "tags", "memorySaver", "siteIds")
        val name = InputValidation.text(InputValidation.string(input, "name"), "账号空间名称", 120)
        val note = InputValidation.text(InputValidation.string(input, "note", "") ?: "", "备注", 2000, true)
        val tags = inputTags(input, "tags")
        val memorySaver = InputValidation.string(input, "memorySaver", "maximum") ?: "maximum"
        require(memorySaver == "maximum" || memorySaver == "off") { "内存节省选项无效" }
        val siteIds = if (input.has("siteIds")) {
            val element = input.get("siteIds")
            require(!element.isJsonNull && element.isJsonArray && element.asJsonArray.size() <= 1000) { "网站空间必须是数组" }
            element.asJsonArray.map {
                require(it.isJsonPrimitive && it.asJsonPrimitive.isString) { "网站空间 ID 必须是文本" }
                InputValidation.id(it.asString, "网站空间 ID")
            }.also { require(it.distinct().size == it.size) { "网站空间不能重复" } }
        } else emptyList()
        return mutate { current ->
            require(siteIds.all { id -> current.sites.any { it.id == id } }) { "网站空间不存在" }
            val space = Space(InputValidation.newId(), name, note, tags, memorySaver, Instant.now().toString().toMillisIso())
            val accounts = current.accounts.toMutableList()
            val shortcuts = current.shortcuts.toMutableList()
            siteIds.forEach { siteId ->
                val site = current.sites.first { it.id == siteId }
                accounts += AccountEntry(InputValidation.newId(), site.id, space.id, space.name)
                shortcuts += Shortcut(InputValidation.newId(), space.id, site.id, site.name, site.url)
            }
            current.copy(spaces = current.spaces + space, accounts = accounts, shortcuts = shortcuts)
        }
    }

    @Synchronized
    fun updateSpace(id: String, input: JsonObject): AppData {
        val spaceId = InputValidation.id(id, "账号空间 ID")
        requireKeys(input, "name", "note", "tags", "memorySaver")
        require(input.size() > 0) { "请选择需要更新的账号空间字段" }
        return mutate { current ->
            val existing = current.spaces.firstOrNull { it.id == spaceId } ?: error("账号空间不存在")
            val updated = existing.copy(
                name = if (input.has("name")) InputValidation.text(InputValidation.string(input, "name"), "账号空间名称", 120) else existing.name,
                note = if (input.has("note")) InputValidation.text(InputValidation.string(input, "note"), "备注", 2000, true) else existing.note,
                tags = if (input.has("tags")) InputValidation.tags(input.get("tags")) else existing.tags,
                memorySaver = if (input.has("memorySaver")) InputValidation.string(input, "memorySaver") ?: "" else existing.memorySaver,
            )
            current.copy(spaces = current.spaces.map { if (it.id == spaceId) updated else it })
        }
    }

    @Synchronized
    fun deleteSpace(id: String): AppData {
        val spaceId = InputValidation.id(id, "账号空间 ID")
        return mutate { current ->
            require(current.spaces.any { it.id == spaceId }) { "账号空间不存在" }
            current.copy(spaces = current.spaces.filterNot { it.id == spaceId },
                accounts = current.accounts.filterNot { it.spaceId == spaceId },
                shortcuts = current.shortcuts.filterNot { it.spaceId == spaceId })
        }
    }

    @Synchronized
    fun createSite(input: JsonObject): AppData {
        val site = parseSite(input).copy(id = InputValidation.newId())
        return mutate { it.copy(sites = it.sites + site) }
    }

    @Synchronized
    fun updateSite(id: String, input: JsonObject): AppData {
        val siteId = InputValidation.id(id, "网站空间 ID")
        val parsed = parseSite(input)
        return mutate { current ->
            val previous = current.sites.firstOrNull { it.id == siteId } ?: error("网站空间不存在")
            val updated = previous.copy(name = parsed.name, url = parsed.url, color = parsed.color)
            val shortcuts = current.shortcuts.map { shortcut ->
                if (shortcut.siteId != siteId) shortcut else shortcut.copy(
                    title = if (shortcut.title == previous.name) updated.name else shortcut.title,
                    url = if (shortcut.url == previous.url) updated.url else shortcut.url,
                )
            }
            current.copy(sites = current.sites.map { if (it.id == siteId) updated else it }, shortcuts = shortcuts)
        }
    }

    @Synchronized
    fun deleteSite(id: String): AppData {
        val siteId = InputValidation.id(id, "网站空间 ID")
        return mutate { current ->
            require(current.sites.any { it.id == siteId }) { "网站空间不存在" }
            current.copy(sites = current.sites.filterNot { it.id == siteId },
                accounts = current.accounts.filterNot { it.siteId == siteId },
                shortcuts = current.shortcuts.map { if (it.siteId == siteId) it.copy(siteId = null) else it })
        }
    }

    @Synchronized
    fun addAccount(input: JsonObject): AppData = mutate { current ->
        requireKeys(input, "siteId", "spaceId", "spaceName", "label", "tags")
        require(!(input.has("spaceId") && input.has("spaceName"))) { "请在已有账号空间和新账号空间中选择一种" }
        val siteId = InputValidation.id(InputValidation.string(input, "siteId") ?: "", "网站空间 ID")
        val site = current.sites.firstOrNull { it.id == siteId } ?: error("网站空间不存在")
        val label = InputValidation.text(InputValidation.string(input, "label"), "账号名称", 120)
        val requestedSpaceId = if (input.has("spaceId")) InputValidation.id(InputValidation.string(input, "spaceId") ?: "", "账号空间 ID") else null
        val space = if (requestedSpaceId != null) current.spaces.firstOrNull { it.id == requestedSpaceId } ?: error("账号空间不存在")
            else Space(InputValidation.newId(),
                InputValidation.text(InputValidation.string(input, "spaceName", label) ?: label, "账号空间名称", 120), "",
                inputTags(input, "tags"), "maximum", Instant.now().toString().toMillisIso())
        require(current.accounts.none { it.siteId == siteId && it.spaceId == space.id }) { "此网站空间已经关联到该账号空间" }
        val accounts = current.accounts + AccountEntry(InputValidation.newId(), site.id, space.id, label)
        val shortcuts = current.shortcuts + Shortcut(InputValidation.newId(), space.id, site.id, site.name, site.url)
        current.copy(spaces = if (requestedSpaceId == null) current.spaces + space else current.spaces,
            accounts = accounts, shortcuts = shortcuts)
    }

    @Synchronized
    fun updateAccount(id: String, label: String): AppData {
        val accountId = InputValidation.id(id, "账号入口 ID")
        val nextLabel = InputValidation.text(label, "账号名称", 120)
        return mutate { current ->
            require(current.accounts.any { it.id == accountId }) { "账号入口不存在" }
            current.copy(accounts = current.accounts.map { if (it.id == accountId) it.copy(label = nextLabel) else it })
        }
    }

    @Synchronized
    fun removeAccount(id: String): AppData {
        val accountId = InputValidation.id(id, "账号入口 ID")
        return mutate { current ->
            val account = current.accounts.firstOrNull { it.id == accountId } ?: error("账号入口不存在")
            val shortcuts = current.shortcuts.map { if (it.spaceId == account.spaceId && it.siteId == account.siteId) it.copy(siteId = null) else it }
            current.copy(accounts = current.accounts.filterNot { it.id == accountId }, shortcuts = shortcuts)
        }
    }

    @Synchronized
    fun addShortcut(input: JsonObject): AppData {
        val shortcut = parseShortcut(input).copy(id = InputValidation.newId())
        return mutate { current ->
            require(current.spaces.any { it.id == shortcut.spaceId }) { "账号空间不存在" }
            require(shortcut.siteId == null || current.accounts.any { it.siteId == shortcut.siteId && it.spaceId == shortcut.spaceId }) { "网址引用的网站空间与账号空间关联不存在" }
            current.copy(shortcuts = current.shortcuts + shortcut)
        }
    }

    @Synchronized
    fun updateShortcut(id: String, input: JsonObject): AppData {
        val shortcutId = InputValidation.id(id, "快捷网址 ID")
        val parsed = parseShortcut(input, includeSpaceId = false)
        return mutate { current ->
            val existing = current.shortcuts.firstOrNull { it.id == shortcutId } ?: error("快捷网址不存在")
            require(parsed.siteId == null || current.accounts.any { it.siteId == parsed.siteId && it.spaceId == existing.spaceId }) { "网址引用的网站空间与账号空间关联不存在" }
            current.copy(shortcuts = current.shortcuts.map { if (it.id == shortcutId) existing.copy(siteId = parsed.siteId, title = parsed.title, url = parsed.url) else it })
        }
    }

    @Synchronized
    fun removeShortcut(id: String): AppData {
        val shortcutId = InputValidation.id(id, "快捷网址 ID")
        return mutate { current ->
            require(current.shortcuts.any { it.id == shortcutId }) { "快捷网址不存在" }
            current.copy(shortcuts = current.shortcuts.filterNot { it.id == shortcutId })
        }
    }

    @Synchronized
    fun exportConfiguration(): PortableConfiguration {
        val current = getData()
        return PortableConfiguration(1, current.sites, current.spaces, current.accounts, current.shortcuts)
    }

    @Synchronized
    fun validatePortable(input: PortableConfiguration): AppData = validate(
        AppData(input.schemaVersion, input.sites, input.spaces, input.accounts, input.shortcuts, AppSettings())
    )
    @Synchronized
    fun applyImported(data: AppData): String {
        val previous = getData()
        val next = validate(data)
        val backup = File(root, "store.pre-import-${UUID.randomUUID()}.json")
        writeAtomic(backup, gson.toJson(previous))
        persist(next, previous)
        this.data = next
        return backup.absolutePath
    }

    @Synchronized
    fun replaceFromTransfer(data: AppData): AppData {
        val previous = getData()
        val next = validate(data)
        persist(next, previous)
        this.data = next
        return copy(next)
    }

    private fun mutate(transform: (AppData) -> AppData): AppData {
        val previous = getData()
        val next = validate(transform(previous))
        persist(next, previous)
        data = next
        return copy(next)
    }

    private fun persist(next: AppData, previous: AppData) {
        val content = gson.toJson(next)
        require(content.toByteArray(StandardCharsets.UTF_8).size <= MAX_STORE_BYTES) { "账号数据超过存储容量上限" }
        if (storeFile.exists()) writeAtomic(backupFile, gson.toJson(previous))
        writeAtomic(storeFile, content)
    }

    private fun writeAtomic(destination: File, content: String) {
        val temp = File(root, ".${destination.name}.tmp-${UUID.randomUUID()}")
        try {
            FileOutputStream(temp).use { stream ->
                stream.write(content.toByteArray(StandardCharsets.UTF_8))
                stream.fd.sync()
            }
            try {
                Files.move(temp.toPath(), destination.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
            } catch (_: Exception) {
                Files.move(temp.toPath(), destination.toPath(), StandardCopyOption.REPLACE_EXISTING)
            }
        } finally {
            if (temp.exists()) temp.delete()
        }
    }

    private fun read(file: File): AppData? {
        if (!file.exists()) return null
        return try {
            require(file.isFile && file.length() <= MAX_STORE_BYTES) { "存储文件过大或不是普通文件" }
            validate(PortableJson.parseApp(JsonParser.parseString(file.readText(StandardCharsets.UTF_8))))
        } catch (error: Exception) {
            warnings += "存储文件无法读取：${file.name}；原文件已保留。${error.message ?: "格式无效"}"
            null
        }
    }

    private fun parseSite(input: JsonObject): Site {
        requireKeys(input, "name", "url", "color")
        val name = InputValidation.text(InputValidation.string(input, "name"), "网站空间名称", 120)
        val url = InputValidation.url(InputValidation.string(input, "url"))
        val color = InputValidation.string(input, "color", "#28634f") ?: "#28634f"
        require(Regex("^#[0-9a-fA-F]{6}$").matches(color)) { "颜色必须为六位十六进制色值" }
        return Site(name = name, url = url, color = color.lowercase(Locale.ROOT))
    }

    private fun parseShortcut(input: JsonObject, includeSpaceId: Boolean = true): Shortcut {
        if (includeSpaceId) requireKeys(input, "spaceId", "siteId", "title", "url") else requireKeys(input, "siteId", "title", "url")
        val spaceId = if (includeSpaceId) InputValidation.id(InputValidation.string(input, "spaceId") ?: "", "账号空间 ID") else ""
        val siteId = if (input.has("siteId")) InputValidation.id(InputValidation.string(input, "siteId") ?: "", "网站空间 ID") else null
        return Shortcut(spaceId = spaceId, siteId = siteId,
            title = InputValidation.text(InputValidation.string(input, "title"), "快捷方式名称", 160),
            url = InputValidation.url(InputValidation.string(input, "url")))
    }

    private fun validate(input: AppData): AppData {
        require(input.schemaVersion == 1) { "不支持此存储数据版本" }
        require(input.sites.size <= 1000 && input.spaces.size <= 5000 && input.accounts.size <= 50000 && input.shortcuts.size <= 100000) { "账号数据超过允许数量" }
        val sites = input.sites.map { site ->
            val id = InputValidation.id(site.id)
            parseSite(JsonObject().apply { addProperty("name", site.name); addProperty("url", site.url); addProperty("color", site.color) }).copy(id = id)
        }
        val spaces = input.spaces.map { space ->
            val id = InputValidation.id(space.id)
            val name = InputValidation.text(space.name, "账号空间名称", 120)
            val note = InputValidation.text(space.note, "备注", 2000, true)
            require(space.memorySaver == "maximum" || space.memorySaver == "off") { "内存节省选项无效" }
            val tags = space.tags.flatMap { listOf(InputValidation.text(it, "标签", 30, true)) }.filter(String::isNotEmpty).distinct()
            require(tags.size <= 20) { "标签必须是最多 20 项的数组" }
            require(Regex("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$").matches(space.createdAt)) { "账号空间创建时间无效" }
            Instant.parse(space.createdAt)
            space.copy(id = id, name = name, note = note, tags = tags)
        }
        val accounts = input.accounts.map { account ->
            AccountEntry(InputValidation.id(account.id), InputValidation.id(account.siteId, "网站空间 ID"),
                InputValidation.id(account.spaceId, "账号空间 ID"), InputValidation.text(account.label, "账号名称", 120))
        }
        val shortcuts = input.shortcuts.map { shortcut ->
            val parsed = parseShortcut(JsonObject().apply {
                addProperty("spaceId", shortcut.spaceId); if (shortcut.siteId != null) addProperty("siteId", shortcut.siteId)
                addProperty("title", shortcut.title); addProperty("url", shortcut.url)
            })
            parsed.copy(id = InputValidation.id(shortcut.id))
        }
        val allIds = (sites.map { it.id } + spaces.map { it.id } + accounts.map { it.id } + shortcuts.map { it.id })
        require(allIds.distinct().size == allIds.size) { "存储数据包含重复 ID" }
        val siteIds = sites.map { it.id }.toSet()
        val spaceIds = spaces.map { it.id }.toSet()
        val pairs = mutableSetOf<String>()
        accounts.forEach { account ->
            require(account.siteId in siteIds && account.spaceId in spaceIds) { "账号引用的网站空间或账号空间不存在" }
            require(pairs.add("${account.siteId}/${account.spaceId}")) { "同一网站空间在同一账号空间不能重复关联账号" }
        }
        shortcuts.forEach { shortcut ->
            require(shortcut.spaceId in spaceIds) { "快捷方式引用的账号空间不存在" }
            if (shortcut.siteId != null) require("${shortcut.siteId}/${shortcut.spaceId}" in pairs) { "快捷方式引用的网站空间与账号空间关联不存在" }
        }
        return AppData(1, sites, spaces, accounts, shortcuts, AppSettings())
    }

    private fun inputTags(input: JsonObject, key: String): List<String> =
        if (input.has(key)) InputValidation.tags(input.get(key)) else emptyList()

    private fun requireKeys(input: JsonObject, vararg allowed: String) {
        val set = allowed.toSet()
        require(input.keySet().all(set::contains)) { "参数包含不支持的字段" }
    }

    private fun defaultData() = AppData(sites = listOf(
        Site(InputValidation.newId(), "Google", "https://www.google.com/", "#4285f4"),
        Site(InputValidation.newId(), "muse.ai", "https://muse.ai/", "#8b5cf6"),
        Site(InputValidation.newId(), "GitHub", "https://github.com/", "#24292f"),
    ))

    private fun copy(data: AppData): AppData = data.copy(
        sites = data.sites.map { it.copy() }, spaces = data.spaces.map { it.copy(tags = it.tags.toList()) },
        accounts = data.accounts.map { it.copy() }, shortcuts = data.shortcuts.map { it.copy() },
        settings = AppSettings(),
    )

    private fun String.toMillisIso(): String {
        val instant = Instant.parse(this)
        return java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(java.time.ZoneOffset.UTC).format(instant)
    }

    companion object { private const val MAX_STORE_BYTES = 32 * 1024 * 1024 }
}
