package com.multichrome.android.data

import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class InputValidationTest {
    @Test
    fun normalizesAndPreservesCompleteHttpUrls() {
        assertEquals("https://github.com/openai/codex/issues?q=state%3Aopen#top", InputValidation.url("github.com/openai/codex/issues?q=state%3Aopen#top"))
        assertEquals("http://localhost:8080/account?a=1#test", InputValidation.url("http://localhost:8080/account?a=1#test"))
        assertEquals("https://127.0.0.1:8080/account", InputValidation.url("127.0.0.1:8080/account"))
    }

    @Test
    fun preservesUnicodeHostPortsAndRawPathComponents() {
        assertEquals("https://xn--fsqu00a.xn--0zwm56d:8443/account?q=%E4%B8%AD#section", InputValidation.url("https://例子.测试:8443/account?q=%E4%B8%AD#section"))
        assertEquals("https://xn--fsqu00a.xn--0zwm56d:443/目录", InputValidation.url("例子.测试:443/目录"))
        assertEquals("http://[::1]:8080/account", InputValidation.url("http://[::1]:8080/account"))
    }

    @Test
    fun rejectsCredentialsAndInvalidPortsWithUnicodeHosts() {
        listOf("https://user:password@例子.测试:8443/account", "https://user@例子.测试", "https://例子.测试:65536/account", "https://例子.测试:abc/account")
            .forEach { value -> assertThrows(IllegalArgumentException::class.java) { InputValidation.url(value) } }
    }

    @Test
    fun rejectsExecutableAndCredentialBearingUrls() {
        listOf("javascript:alert(1)", "file:///data/local/tmp", "https://user:password@example.com", "ftp://example.com", "https://example.com\\\\path")
            .forEach { value -> assertThrows(IllegalArgumentException::class.java) { InputValidation.url(value) } }
    }

    @Test
    fun validatesStableUuidProfileIdentitiesAndTextLimits() {
        val id = "11111111-1111-4111-8111-111111111111"
        assertEquals(id, InputValidation.id(id.uppercase()))
        assertThrows(IllegalArgumentException::class.java) { InputValidation.id("../profile") }
        assertThrows(IllegalArgumentException::class.java) { InputValidation.text("x".repeat(121), "name", 120) }
    }

    @Test
    fun acceptsLegacyDesktopConfigWithoutOptionalSpaceTags() {
        val json = """
            {"schemaVersion":1,"sites":[],"spaces":[{"id":"22222222-2222-4222-8222-222222222222","name":"Old","note":"","memorySaver":"maximum","createdAt":"2026-11-29T01:00:00.000Z"}],"accounts":[],"shortcuts":[]}
        """.trimIndent()
        assertEquals(emptyList<String>(), PortableJson.parsePortable(JsonParser.parseString(json)).spaces.single().tags)
    }

    @Test
    fun rejectsUnexpectedPortableBrowserDataAndMissingFields() {
        val base = """{"schemaVersion":1,"sites":[],"spaces":[],"accounts":[],"shortcuts":[]}"""
        val injected = """{"schemaVersion":1,"sites":[],"spaces":[],"accounts":[],"shortcuts":[],"cookies":[]}"""
        assertEquals(1, PortableJson.parsePortable(JsonParser.parseString(base)).schemaVersion)
        assertThrows(IllegalArgumentException::class.java) { PortableJson.parsePortable(JsonParser.parseString(injected)) }
        assertThrows(IllegalArgumentException::class.java) { PortableJson.parsePortable(JsonParser.parseString("""{"schemaVersion":1,"sites":[],"spaces":[]}""")) }
    }
}
