package com.multichrome.android.data

import android.app.Application
import com.google.gson.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import java.io.File

@RunWith(RobolectricTestRunner::class)
class AppStoreTest {
    private lateinit var context: Application
    private lateinit var directory: File

    @Before
    fun resetStore() {
        context = RuntimeEnvironment.getApplication()
        directory = File(context.filesDir, "multichrome")
        directory.deleteRecursively()
    }

    @Test
    fun defaultSitesAndManagedRecordsSurviveReload() {
        val store = AppStore(context)
        val initial = store.initialize()
        assertEquals(listOf("Google", "muse.ai", "GitHub"), initial.sites.map { it.name })

        val siteId = initial.sites.first { it.name == "GitHub" }.id
        val created = store.createSpace(JsonObject().apply {
            addProperty("name", "工作 GitHub")
            addProperty("note", "项目账号")
            add("tags", com.google.gson.JsonParser.parseString("[\"work\",\"github\"]"))
            add("siteIds", com.google.gson.JsonParser.parseString("[\"$siteId\"]"))
        })
        assertEquals(1, created.accounts.size)
        assertEquals(1, created.shortcuts.size)

        store.updateSpace(created.spaces.single().id, JsonObject().apply {
            add("tags", com.google.gson.JsonParser.parseString("[\"work\"]"))
        })
        val reloaded = AppStore(context).initialize()
        assertEquals(listOf("work"), reloaded.spaces.single().tags)
        assertEquals(created.spaces.single().id, reloaded.accounts.single().spaceId)
        assertTrue(File(directory, "store.json.bak").isFile)
    }

    @Test
    fun siteAndAccountRemovalPreserveOtherBrowserSpaces() {
        val store = AppStore(context)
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
