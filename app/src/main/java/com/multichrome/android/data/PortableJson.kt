package com.multichrome.android.data

import com.google.gson.Gson
import com.google.gson.JsonElement
import com.google.gson.JsonObject

object PortableJson {
    private val gson = Gson()
    private val portableKeys = setOf("schemaVersion", "sites", "spaces", "accounts", "shortcuts")
    private val appKeys = portableKeys + "settings"

    fun parsePortable(element: JsonElement): PortableConfiguration {
        val root = objectValue(element, "配置")
        exactKeys(root, portableKeys, "配置")
        validateCollections(root)
        val value = gson.fromJson(root, PortableConfiguration::class.java)
        require(value.schemaVersion == 1) { "不支持此存储数据版本" }
        return value
    }

    fun parseApp(element: JsonElement): AppData {
        val root = objectValue(element, "存储数据")
        exactKeys(root, appKeys, "存储数据")
        val settings = objectValue(root.get("settings"), "设置")
        exactKeys(settings, setOf("chromePath"), "设置", optional = setOf("chromePath"))
        if (settings.has("chromePath")) stringField(settings, "chromePath", "Chrome 路径")
        validateCollections(root)
        val portable = gson.fromJson(root, PortableConfiguration::class.java)
        require(portable.schemaVersion == 1) { "不支持此存储数据版本" }
        return AppData(1, portable.sites, portable.spaces, portable.accounts, portable.shortcuts, AppSettings())
    }

    private fun validateCollections(root: JsonObject) {
        integerField(root, "schemaVersion", "schemaVersion")
        validateArray(root.get("sites"), "网站空间") { element ->
            val item = objectValue(element, "网站空间")
            exactKeys(item, setOf("id", "name", "url", "color"), "网站空间")
            listOf("id", "name", "url", "color").forEach { stringField(item, it, "网站空间.$it") }
        }
        validateArray(root.get("spaces"), "账号空间") { element ->
            val item = objectValue(element, "账号空间")
            exactKeys(item, setOf("id", "name", "note", "tags", "memorySaver", "createdAt"), "账号空间", optional = setOf("tags"))
            listOf("id", "name", "note", "memorySaver", "createdAt").forEach { stringField(item, it, "账号空间.$it") }
            if (item.has("tags")) validateArray(item.get("tags"), "标签") { tag ->
                require(tag.isJsonPrimitive && tag.asJsonPrimitive.isString) { "标签必须是文本" }
            }
        }
        validateArray(root.get("accounts"), "账号入口") { element ->
            val item = objectValue(element, "账号入口")
            exactKeys(item, setOf("id", "siteId", "spaceId", "label"), "账号入口")
            listOf("id", "siteId", "spaceId", "label").forEach { stringField(item, it, "账号入口.$it") }
        }
        validateArray(root.get("shortcuts"), "快捷网址") { element ->
            val item = objectValue(element, "快捷网址")
            exactKeys(item, setOf("id", "spaceId", "siteId", "title", "url"), "快捷网址", optional = setOf("siteId"))
            listOf("id", "spaceId", "title", "url").forEach { stringField(item, it, "快捷网址.$it") }
            if (item.has("siteId")) stringField(item, "siteId", "快捷网址.siteId")
        }
    }

    private fun validateArray(element: JsonElement?, label: String, validateItem: (JsonElement) -> Unit) {
        require(element != null && element.isJsonArray) { "${label}必须是数组" }
        element.asJsonArray.forEach(validateItem)
    }

    private fun objectValue(element: JsonElement?, label: String): JsonObject {
        require(element != null && element.isJsonObject) { "${label}必须是对象" }
        return element.asJsonObject
    }

    private fun exactKeys(value: JsonObject, allowed: Set<String>, label: String, optional: Set<String> = emptySet()) {
        require(value.keySet().all(allowed::contains) && (allowed - optional).all(value::has)) { "${label}字段缺失或包含不支持的字段" }
    }

    private fun stringField(value: JsonObject, key: String, label: String) {
        val field = value.get(key)
        require(field != null && field.isJsonPrimitive && field.asJsonPrimitive.isString) { "${label}必须是文本" }
    }

    private fun integerField(value: JsonObject, key: String, label: String) {
        val field = value.get(key)
        require(field != null && field.isJsonPrimitive && field.asJsonPrimitive.isNumber && field.asInt.toDouble() == field.asDouble) { "${label}必须是整数" }
    }
}
