package com.multichrome.android.data

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File
import java.util.UUID

class AppStoreTest {
    private lateinit var directory: File

    @Before
    fun resetStore() {
        directory = File(System.getProperty("java.io.tmpdir"), "multichrome-test-${UUID.randomUUID()}")
        directory.mkdirs()
    }

    @After
    fun cleanStore() {
        directory.deleteRecursively()
    }

    @Test
    fun defaultSitesAndManagedRecordsSurviveReload() {
        val store = AppStore(directory)
        val initial = store.initialize()
        assertEquals(listOf("Google", "muse.ai", "GitHub"), initial.sites.map { it.name })

        val siteId = initial.sites.first { it.name == "GitHub" }.id
        val created = store.createSpace(JsonObject().apply {
            addProperty("name", "工作 GitHub")
            addProperty("note", "项目账号")
            add("tags", JsonParser.parseString("[\"work\",\"github\"]"))
            add("siteIds", JsonParser.parseString("[\"$siteId\"]"))
        })
        assertEquals(1, created.accounts.size)
        assertEquals(1, created.shortcuts.size)

        store.updateSpace(created.spaces.single().id, JsonObject().apply {
            add("tags", JsonParser.parseString("[\"work\"]"))
        })
        val reloaded = AppStore(directory).initialize()
        assertEquals(listOf("work"), reloaded.spaces.single().tags)
        assertEquals(created.spaces.single().id, reloaded.accounts.single().spaceId)
        assertTrue(File(directory, "store.json.bak").isFile)
    }

    @Test
    fun siteAndAccountRemovalPreserveOtherBrowserSpaces() {
        val store = AppStore(directory)
        val initial = store.initialize()
        val github = initial.sites.first { it.name == "GitHub" }
        val first = store.createSpace(JsonObject().apply { addProperty("name", "一号") })
        val second = store.createSpace(JsonObject().apply { addProperty("name", "二号") })
        val account = store.addAccount(JsonObject().apply {
            addProperty("siteId", github.id)
            addProperty("spaceId", first.spaces.last().id)
            addProperty("label", "工作身份")
        })
        assertEquals(1, account.accounts.size)
        val removedEntry = store.removeAccount(account.accounts.single().id)
        assertTrue(removedEntry.accounts.isEmpty())
        assertEquals(2, removedEntry.spaces.size)
        val removedSpace = store.deleteSpace(second.spaces.last().id)
        assertEquals(first.spaces.single().id, removedSpace.spaces.single().id)
        assertFalse(removedSpace.shortcuts.any { it.spaceId == second.spaces.last().id })
    }
}
