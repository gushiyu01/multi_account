package com.multichrome.android.data

import com.google.gson.JsonElement
import com.google.gson.JsonObject
import java.util.UUID
import java.net.IDN
import java.net.URI
import java.net.URL

object InputValidation {
    private val idPattern = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89a-fA-F][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")

    fun id(value: String, label: String = "ID"): String {
        require(idPattern.matches(value)) { "${label}必须是有效的 UUID" }
        return value.lowercase()
    }

    fun newId(): String = UUID.randomUUID().toString()

    fun text(value: String?, label: String, maximum: Int, allowEmpty: Boolean = false): String {
        val normalized = value?.trim() ?: throw IllegalArgumentException("${label}必须是文本")
        require((allowEmpty || normalized.isNotEmpty()) && normalized.length <= maximum && normalized.none { it == '\u0000' || it == '\u000b' || it == '\u000c' || it == '\u007f' }) {
            "${label}不能为空且长度不能超过 ${maximum} 个字符"
        }
        return normalized
    }

    fun url(raw: String?): String {
        val input = text(raw, "网址", 4096)
        require(!input.startsWith("--") && input.none { it <= ' ' || it == '\u007f' || it == '\\' }) {
            "网址不能包含命令参数、空白、控制字符或反斜线"
        }
        val hostWithPort = Regex("^(?:localhost|[a-z\\d][a-z\\d.-]*\\.[a-z\\d.-]+|\\[[a-f\\d:]+\\]):\\d+(?:[/?#]|$)", RegexOption.IGNORE_CASE).containsMatchIn(input)
        val hasScheme = Regex("^[a-z][a-z0-9+.-]*:", RegexOption.IGNORE_CASE).containsMatchIn(input) && !hostWithPort
        val normalized = if (input.startsWith("//")) "https:$input"
            else if (hasScheme) input
            else "https://$input"
        val parsed = try { URI(normalized) } catch (_: Exception) { throw IllegalArgumentException("请输入有效的 HTTP 或 HTTPS 网址") }
        val scheme = parsed.scheme?.lowercase()
        require(scheme == "http" || scheme == "https") {
            "只支持不含用户名和密码的 HTTP 或 HTTPS 网址"
        }
        // URI treats Unicode authorities as registry-based and leaves host, port and
        // userInfo unset. Read all three from the same URL parse so no part is lost.
        val authority = try { URL(normalized) } catch (_: Exception) { throw IllegalArgumentException("请输入有效的 HTTP 或 HTTPS 网址") }
        val rawHost = authority.host.removePrefix("[").removeSuffix("]")
        require(rawHost.isNotBlank() && authority.userInfo == null) {
            "只支持不含用户名和密码的 HTTP 或 HTTPS 网址"
        }
        val host = if (rawHost.contains(':')) "[$rawHost]" else IDN.toASCII(rawHost).lowercase()
        val path = parsed.rawPath?.ifEmpty { "/" } ?: "/"
        require(authority.port == -1 || authority.port in 0..65535) { "网址端口无效" }
        val port = authority.port.takeIf { it >= 0 }?.let { ":$it" } ?: ""
        val result = "$scheme://$host$port$path${parsed.rawQuery?.let { "?$it" } ?: ""}${parsed.rawFragment?.let { "#$it" } ?: ""}"
        require(result.length <= 4096) { "网址长度不能超过 4096 个字符" }
        return result
    }

    fun tags(elements: JsonElement?, label: String = "标签"): List<String> {
        require(elements != null && !elements.isJsonNull && elements.isJsonArray && elements.asJsonArray.size() <= 20) { "${label}必须是最多 20 项的数组" }
        return elements.asJsonArray.map {
            require(it.isJsonPrimitive && it.asJsonPrimitive.isString) { "${label}必须是文本" }
            text(it.asString, label, 30, true)
        }.filter(String::isNotEmpty).distinct()
    }

    fun objectArg(element: JsonElement?, label: String): JsonObject {
        require(element != null && element.isJsonObject) { "${label}必须是对象" }
        return element.asJsonObject
    }

    fun string(obj: JsonObject, key: String, fallback: String? = null): String? {
        val value = obj.get(key)
        if (value == null) return fallback
        require(!value.isJsonNull && value.isJsonPrimitive && value.asJsonPrimitive.isString) { "${key}必须是文本" }
        return value.asString
    }

    fun optionalId(value: String?, label: String): String? = value?.takeIf(String::isNotBlank)?.let { id(it, label) }
}
