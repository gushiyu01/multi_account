package com.multichrome.android.transfer

import com.multichrome.android.data.AccountEntry
import com.multichrome.android.data.PortableConfiguration
import com.multichrome.android.data.Shortcut
import com.multichrome.android.data.Site
import com.multichrome.android.data.Space
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class TransferCodecTest {
    @Test
    fun decodesDesktopExportFixture() {
        val encrypted = javaClass.getResourceAsStream("/desktop-compatible.multichrome")!!.use { it.readBytes() }
        val decoded = TransferCodec.decode(encrypted, PASSWORD)
        assertEquals(EXPORTED_AT, decoded.exportedAt)
        assertEquals(sampleConfiguration(), decoded.data)
    }

    @Test
    fun androidRoundTripUsesThePortableEnvelope() {
        val encoded = TransferCodec.encode(sampleConfiguration(), PASSWORD, EXPORTED_AT)
        val decoded = TransferCodec.decode(encoded, PASSWORD)
        assertEquals(sampleConfiguration(), decoded.data)
    }

    @Test
    fun rejectsWrongPasswordAndShortPasswords() {
        val encoded = TransferCodec.encode(sampleConfiguration(), PASSWORD, EXPORTED_AT)
        assertThrows(IllegalArgumentException::class.java) { TransferCodec.decode(encoded, "wrong-password") }
        assertThrows(IllegalArgumentException::class.java) { TransferCodec.encode(sampleConfiguration(), "short") }
    }

    private fun sampleConfiguration() = PortableConfiguration(
        schemaVersion = 1,
        sites = listOf(Site(SITE_ID, "GitHub", "https://github.com/", "#24292f")),
        spaces = listOf(Space(SPACE_ID, "Android test", "desktop compatibility", listOf("mobile", "验证"), "maximum", SPACE_CREATED)),
        accounts = listOf(AccountEntry(ACCOUNT_ID, SITE_ID, SPACE_ID, "GitHub work")),
        shortcuts = listOf(Shortcut(SHORTCUT_ID, SPACE_ID, SITE_ID, "Issues", "https://github.com/org/repo/issues?state=open#top")),
    )

    companion object {
        private const val PASSWORD = "test-password-android"
        private const val EXPORTED_AT = "2026-11-30T12:00:00.000Z"
        private const val SPACE_CREATED = "2026-11-29T01:00:00.000Z"
        private const val SITE_ID = "11111111-1111-4111-8111-111111111111"
        private const val SPACE_ID = "22222222-2222-4222-8222-222222222222"
        private const val ACCOUNT_ID = "33333333-3333-4333-8333-333333333333"
        private const val SHORTCUT_ID = "44444444-4444-4444-8444-444444444444"
    }
}
