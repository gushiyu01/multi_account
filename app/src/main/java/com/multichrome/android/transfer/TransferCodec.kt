package com.multichrome.android.transfer

import com.google.gson.Gson
import com.google.gson.JsonParser
import com.multichrome.android.data.PortableConfiguration
import com.multichrome.android.data.PortableJson
import org.bouncycastle.crypto.generators.SCrypt
import java.nio.charset.StandardCharsets
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

object TransferCodec {
    private const val FORMAT = "multichrome-configuration"
    private const val ENCRYPTION = "aes-256-gcm+scrypt-v1"
    private const val VERSION = 1
    private const val KEY_BYTES = 32
    private const val MAX_FILE_BYTES = 48 * 1024 * 1024
    private const val MAX_CONFIGURATION_BYTES = 32 * 1024 * 1024
    private val gson = Gson()

    data class Decoded(val data: PortableConfiguration, val exportedAt: String)

    fun encode(data: PortableConfiguration, password: String, exportedAt: String = java.time.format.DateTimeFormatter
        .ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(java.time.ZoneOffset.UTC).format(java.time.Instant.now())): ByteArray {
        validatePassword(password)
        validateTimestamp(exportedAt)
        val plaintext = gson.toJson(data).toByteArray(StandardCharsets.UTF_8)
        require(plaintext.size <= MAX_CONFIGURATION_BYTES) { "配置数据超过 32 MB 上限。" }
        val random = SecureRandom()
        val salt = ByteArray(16).also(random::nextBytes)
        val iv = ByteArray(12).also(random::nextBytes)
        val metadata = metadataJson(exportedAt)
        val key = SCrypt.generate(password.toByteArray(StandardCharsets.UTF_8), salt, 16384, 8, 1, KEY_BYTES)
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
            cipher.updateAAD(metadata.toByteArray(StandardCharsets.UTF_8))
            val encrypted = cipher.doFinal(plaintext)
            require(encrypted.size >= 16) { "配置加密失败。" }
            val ciphertext = encrypted.copyOfRange(0, encrypted.size - 16)
            val tag = encrypted.copyOfRange(encrypted.size - 16, encrypted.size)
            val envelope = """
                {"format":"$FORMAT","version":$VERSION,"exportedAt":"$exportedAt","encryption":"$ENCRYPTION","salt":"${b64(salt)}","iv":"${b64(iv)}","tag":"${b64(tag)}","ciphertext":"${b64(ciphertext)}"}
            """.trimIndent().toByteArray(StandardCharsets.UTF_8)
            require(envelope.size <= MAX_FILE_BYTES) { "配置文件超过 48 MB 上限。" }
            return envelope
        } finally {
            key.fill(0)
            plaintext.fill(0)
        }
    }

    fun decode(encoded: ByteArray, password: String): Decoded {
        validatePassword(password)
        require(encoded.size <= MAX_FILE_BYTES) { "配置文件超过 48 MB 上限。" }
        val envelope = try { JsonParser.parseString(decodeUtf8(encoded)).asJsonObject }
            catch (_: Exception) { throw IllegalArgumentException("配置文件不是完整的 JSON 文件。") }
        val expectedKeys = setOf("format", "version", "exportedAt", "encryption", "salt", "iv", "tag", "ciphertext")
        require(envelope.keySet() == expectedKeys) { "配置文件字段缺失或包含不支持的字段。" }
        require(envelope.get("format").asString == FORMAT) { "这不是 MultiChrome 配置文件。" }
        require(envelope.get("version").asInt == VERSION) { "不支持此配置文件版本。" }
        require(envelope.get("encryption").asString == ENCRYPTION) { "不支持此配置文件加密方式。" }
        val exportedAt = envelope.get("exportedAt").asString
        validateTimestamp(exportedAt)
        val salt = decodeBase64(envelope.get("salt").asString, "salt", 16, exact = true)
        val iv = decodeBase64(envelope.get("iv").asString, "iv", 12, exact = true)
        val tag = decodeBase64(envelope.get("tag").asString, "tag", 16, exact = true)
        val ciphertext = decodeBase64(envelope.get("ciphertext").asString, "ciphertext", MAX_CONFIGURATION_BYTES, exact = false)
        val metadata = metadataJson(exportedAt)
        val key = SCrypt.generate(password.toByteArray(StandardCharsets.UTF_8), salt, 16384, 8, 1, KEY_BYTES)
        val plaintext: ByteArray
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
            cipher.updateAAD(metadata.toByteArray(StandardCharsets.UTF_8))
            plaintext = cipher.doFinal(ciphertext + tag)
        } catch (_: Exception) {
            throw IllegalArgumentException("无法解密配置文件：密码错误或文件已损坏。")
        } finally {
            key.fill(0)
        }
        try {
            require(plaintext.size <= MAX_CONFIGURATION_BYTES) { "配置数据超过 32 MB 上限。" }
            val root = JsonParser.parseString(decodeUtf8(plaintext)).asJsonObject
            val configKeys = setOf("schemaVersion", "sites", "spaces", "accounts", "shortcuts")
            require(root.keySet() == configKeys) { "配置包含不支持的字段；不能导入本机设置或浏览器数据" }
            val configuration = PortableJson.parsePortable(root)
            return Decoded(configuration, exportedAt)
        } catch (error: IllegalArgumentException) {
            throw error
        } catch (_: Exception) {
            throw IllegalArgumentException("解密后的配置数据格式无效。")
        } finally {
            plaintext.fill(0)
        }
    }

    fun validatePassword(password: String) {
        val length = password.codePointCount(0, password.length)
        require(length in 8..256) { "配置文件密码必须是 8 到 256 个有效字符。" }
        var index = 0
        while (index < password.length) {
            val character = password[index]
            if (Character.isHighSurrogate(character)) {
                require(index + 1 < password.length && Character.isLowSurrogate(password[index + 1])) { "配置文件密码必须是有效字符。" }
                index += 2
            } else {
                require(!Character.isLowSurrogate(character)) { "配置文件密码必须是有效字符。" }
                index++
            }
        }
    }

    private fun decodeUtf8(bytes: ByteArray): String = try {
        StandardCharsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(bytes)).toString()
    } catch (_: Exception) {
        throw IllegalArgumentException("配置文件不是有效的 UTF-8 文本。")
    }

    private fun validateTimestamp(value: String) {
        require(Regex("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$").matches(value)) { "配置文件导出时间无效。" }
        try { java.time.Instant.parse(value) } catch (_: Exception) { throw IllegalArgumentException("配置文件导出时间无效。") }
    }

    private fun metadataJson(exportedAt: String) = "{\"format\":\"$FORMAT\",\"version\":$VERSION,\"exportedAt\":\"$exportedAt\",\"encryption\":\"$ENCRYPTION\"}"
    private fun b64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)

    private fun decodeBase64(value: String, label: String, maximum: Int, exact: Boolean): ByteArray {
        require(value.isNotEmpty() && value.length <= ((maximum + 2) / 3) * 4 && value.length % 4 == 0) { "配置文件的 $label 编码无效或过大。" }
        val bytes = try { Base64.getDecoder().decode(value) } catch (_: Exception) { throw IllegalArgumentException("配置文件的 $label 编码无效或过大。") }
        require(bytes.isNotEmpty() && bytes.size <= maximum && (!exact || bytes.size == maximum) && b64(bytes) == value) {
            "配置文件的 $label 编码无效或长度不正确。"
        }
        return bytes
    }
}
