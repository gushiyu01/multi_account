package com.multichrome.android.browser

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.multichrome.android.BrowserActivity
import java.lang.ref.WeakReference

object BrowserSessions {
    private val activities = mutableMapOf<String, MutableList<WeakReference<BrowserActivity>>>()

    @Synchronized
    fun register(activity: BrowserActivity, spaceId: String) {
        val list = activities.getOrPut(spaceId) { mutableListOf() }
        list.removeAll { it.get() == null || it.get() === activity }
        list += WeakReference(activity)
    }

    @Synchronized
    fun unregister(activity: BrowserActivity, spaceId: String) {
        activities[spaceId]?.removeAll { it.get() == null || it.get() === activity }
        if (activities[spaceId].isNullOrEmpty()) activities.remove(spaceId)
    }

    @Synchronized
    fun count(spaceId: String): Int {
        clean()
        return activities[spaceId]?.count { it.get()?.isFinishing == false } ?: 0
    }

    @Synchronized
    fun closeSpace(context: Context, spaceId: String, preserveTabs: Boolean = false) {
        clean()
        activities[spaceId]?.mapNotNull { it.get() }?.toList()?.forEach { it.closeImmediately(preserveTabs) }
        activities.remove(spaceId)
        val taskData = Uri.parse("multichrome://space/${Uri.encode(spaceId)}")
        val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        manager.appTasks.filter { it.taskInfo.baseIntent?.data == taskData }.forEach { it.finishAndRemoveTask() }
        if (!preserveTabs) BrowserActivity.clearSavedTabs(context, spaceId)
    }

    fun open(context: Context, spaceId: String, url: String?, command: String) {
        context.startActivity(browserIntent(context, spaceId, url, command))
    }

    @Synchronized
    fun focus(context: Context, spaceId: String): Boolean {
        clean()
        val activity = activities[spaceId]?.asReversed()?.firstNotNullOfOrNull { it.get() } ?: return false
        context.startActivity(browserIntent(context, spaceId, null, BrowserActivity.COMMAND_FOCUS).apply {
            addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        })
        return !activity.isFinishing
    }

    private fun browserIntent(context: Context, spaceId: String, url: String?, command: String) =
        Intent(context, BrowserActivity::class.java).apply {
            action = BrowserActivity.ACTION_BROWSER
            data = Uri.parse("multichrome://space/${Uri.encode(spaceId)}")
            putExtra(BrowserActivity.EXTRA_SPACE_ID, spaceId)
            putExtra(BrowserActivity.EXTRA_COMMAND, command)
            if (url != null) putExtra(BrowserActivity.EXTRA_URL, url)
            addFlags(Intent.FLAG_ACTIVITY_NEW_DOCUMENT)
        }

    private fun clean() {
        activities.entries.removeAll { (_, refs) ->
            refs.removeAll { it.get() == null || it.get()?.isFinishing == true }
            refs.isEmpty()
        }
    }
}
