package com.multichrome.android.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class BrowserProfileIdentityTest {
    @Test
    fun profileIdentityComesFromImmutableSpaceId() {
        val first = "11111111-1111-4111-8111-111111111111"
        val second = "22222222-2222-4222-8222-222222222222"
        assertEquals("mc-$first", BrowserProfiles.name(first))
        assertEquals(BrowserProfiles.name(first), BrowserProfiles.name(first))
        assertNotEquals(BrowserProfiles.name(first), BrowserProfiles.name(second))
        assertThrows(IllegalArgumentException::class.java) { BrowserProfiles.name("../Default") }
    }
}
