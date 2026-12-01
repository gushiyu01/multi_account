package com.multichrome.android

import android.content.Context
import android.content.Intent
import android.graphics.Rect
import android.net.Uri
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.graphics.Insets
import androidx.core.view.DisplayCutoutCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.multichrome.android.browser.BrowserProfiles
import com.multichrome.android.browser.BrowserSessions
import com.multichrome.android.browser.ExternalNavigation
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

@RunWith(AndroidJUnit4::class)
class BrowserBehaviorTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context: Context = instrumentation.targetContext
    private val spaceId = UUID.randomUUID().toString()
    private val localServer = ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"))
    private val serverThread = thread(isDaemon = true, name = "browser-test-pages") {
        while (!localServer.isClosed) {
            try {
                localServer.accept().use { socket ->
                    socket.soTimeout = 2_000
                    val reader = socket.getInputStream().bufferedReader()
                    while (true) {
                        val line = reader.readLine() ?: break
                        if (line.isEmpty()) break
                    }
                    val body = "<html><title>Local fixture</title><body>Local browser test</body></html>".toByteArray(Charsets.UTF_8)
                    socket.getOutputStream().apply {
                        write("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII))
                        write(body)
                        flush()
                    }
                }
            } catch (_: java.io.IOException) {
                // Closing the fixture interrupts accept; a cancelled WebView request can close a socket early.
            }
        }
    }

    @After
    fun cleanup() {
        instrumentation.runOnMainSync {
            BrowserSessions.closeSpace(context, spaceId, preserveTabs = false)
        }
        localServer.close()
        serverThread.join(2_000)
    }

    @Test
    fun externalLinksCannotSpecifyPrivateComponentsActionsOrGrantFlags() {
        val packageName = context.packageName
        assertNull(ExternalNavigation.sanitize(Uri.parse("intent:#Intent;component=$packageName/.BrowserActivity;end"), packageName))
        assertNull(ExternalNavigation.sanitize(Uri.parse("intent://space/test#Intent;scheme=multichrome;package=$packageName;end"), packageName))
        assertNull(ExternalNavigation.sanitize(Uri.parse("intent://x#Intent;scheme=custom;action=android.intent.action.SEND;end"), packageName))
        assertNull(ExternalNavigation.sanitize(Uri.parse("intent://x#Intent;scheme=custom;SEL;component=$packageName/.BrowserActivity;end"), packageName))
        assertNull(ExternalNavigation.sanitize(Uri.parse("file:///data/data/$packageName/files/store.json"), packageName))
        assertNull(ExternalNavigation.sanitize(Uri.parse("content://private/data"), packageName))
        val safe = ExternalNavigation.sanitize(Uri.parse("intent://scan/#Intent;scheme=zxing;package=com.example.scanner;launchFlags=0x00000003;S.secret=unused;end"), packageName)!!
        assertEquals(Intent.ACTION_VIEW, safe.action)
        assertEquals("zxing://scan/", safe.dataString)
        assertEquals(setOf(Intent.CATEGORY_BROWSABLE), safe.categories)
        assertEquals(Intent.FLAG_ACTIVITY_NEW_TASK, safe.flags)
        assertNull(safe.component)
        assertNull(safe.selector)
        assertNull(safe.extras)
        assertEquals("com.example.scanner", safe.`package`)
    }

    @Test
    fun invalidSpaceFinishesWithoutCrashingDuringDestruction() {
        val monitor = instrumentation.addMonitor(BrowserActivity::class.java.name, null, false)
        try {
            context.startActivity(Intent(context, BrowserActivity::class.java).apply {
                data = Uri.parse("multichrome://invalid/${UUID.randomUUID()}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NEW_DOCUMENT)
            })
            waitUntil { monitor.hits > 0 }
            instrumentation.waitForIdleSync()
            // The old code crashed the target process in onDestroy after the failed UUID check.
            assertEquals(0, BrowserSessions.count(""))
        } finally {
            instrumentation.removeMonitor(monitor)
        }
    }

    @Test
    fun recreationDoesNotReplayTheOriginalOpenTabCommand() {
        requireProfiles()
        ActivityScenario.launch<BrowserActivity>(browserIntent(localUrl("start"))).use { scenario ->
            scenario.onActivity { assertEquals(1, webViews(it).size) }
            repeat(3) {
                scenario.recreate()
                scenario.onActivity { activity ->
                    assertEquals("A restored Activity must keep exactly one original tab", 1, webViews(activity).size)
                    assertEquals(BrowserActivity.COMMAND_FOCUS, activity.intent.getStringExtra(BrowserActivity.EXTRA_COMMAND))
                }
            }
        }
    }

    @Test
    fun backCollapsesControlsThenReturnsToManagementAndClearsTabs() {
        requireProfiles()
        val monitor = instrumentation.addMonitor(MainActivity::class.java.name, null, false)
        try {
            ActivityScenario.launch<BrowserActivity>(browserIntent()).use { scenario ->
                scenario.onActivity { activity ->
                    findDescription(activity.window.decorView, "打开浏览器工具")!!.performClick()
                    assertEquals(View.VISIBLE, panel(activity).visibility)
                    activity.onBackPressedDispatcher.onBackPressed()
                    assertEquals(View.GONE, panel(activity).visibility)
                    assertFalse(activity.isFinishing)
                    activity.onBackPressedDispatcher.onBackPressed()
                }
                val management = instrumentation.waitForMonitorWithTimeout(monitor, 10_000)
                assertNotNull("Back from the first page must explicitly open management", management)
                instrumentation.waitForIdleSync()
                assertEquals(0, BrowserSessions.count(spaceId))
                assertFalse(context.getSharedPreferences("browser-tab-sessions", Context.MODE_PRIVATE).contains(BrowserProfiles.name(spaceId)))
                instrumentation.runOnMainSync { management?.finish() }
            }
        } finally {
            instrumentation.removeMonitor(monitor)
        }
    }

    @Test
    fun narrowWindowAndKeyboardKeepControlsInsideUsableBounds() {
        requireProfiles()
        ActivityScenario.launch<BrowserActivity>(browserIntent()).use { scenario ->
            scenario.onActivity { activity ->
                findDescription(activity.window.decorView, "打开浏览器工具")!!.performClick()
                val stage = browserStage(activity)
                stage.layoutParams = LinearLayout.LayoutParams(dp(activity, 320), dp(activity, 480))
            }
            awaitBrowserLayout(scenario)
            scenario.onActivity { activity ->
                val stage = browserStage(activity)
                assertEquals(dp(activity, 320), stage.width)
                val cutoutInsets = Insets.of(dp(activity, 12), dp(activity, 24), 0, 0)
                val insets = WindowInsetsCompat.Builder()
                    .setDisplayCutout(DisplayCutoutCompat(Rect(cutoutInsets.left, cutoutInsets.top, 0, 0), listOf(Rect(0, 0, cutoutInsets.left, cutoutInsets.top))))
                    .setInsets(WindowInsetsCompat.Type.displayCutout(), cutoutInsets)
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, dp(activity, 180)))
                    .setVisible(WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(), true)
                    .build()
                assertEquals("The synthetic cutout must survive platform conversion", cutoutInsets, insets.getInsets(WindowInsetsCompat.Type.displayCutout()))
                // Supply the same fixture on subsequent window dispatches too: resizing the
                // WebView can otherwise replace a one-off injection with the real, cutout-free insets.
                val fixtureHost = stage.parent as View
                ViewCompat.setOnApplyWindowInsetsListener(fixtureHost) { _, _ -> insets }
                ViewCompat.dispatchApplyWindowInsets(fixtureHost, insets)
            }
            awaitBrowserLayout(scenario)
            scenario.onActivity { activity ->
                val stage = browserStage(activity)
                val safeLeft = dp(activity, 12)
                val safeTop = dp(activity, 24)
                val safeBottom = stage.height - dp(activity, 180)
                val fab = findDescription(activity.window.decorView, "关闭浏览器工具")!!
                val tools = panel(activity)
                val pageHost = webViews(activity).single().parent as View
                val pageBottom = (pageHost.layoutParams as FrameLayout.LayoutParams).bottomMargin
                for (control in listOf(fab, tools)) {
                    val diagnostic = "${control.contentDescription}: x=${control.x}, y=${control.y}, width=${control.width}, height=${control.height}; safe=[$safeLeft,$safeTop,${stage.width},$safeBottom], stage=${stage.width}x${stage.height}, pageBottom=$pageBottom"
                    assertTrue("Controls overlap the left cutout: $diagnostic", control.x >= safeLeft)
                    assertTrue("Controls overlap the top cutout: $diagnostic", control.y >= safeTop)
                    assertTrue("Controls overflow the narrow window: $diagnostic", control.x + control.width <= stage.width)
                    assertTrue("Keyboard covers controls: $diagnostic", control.y + control.height <= safeBottom)
                }
                assertEquals(dp(activity, 180), pageBottom)
                // Changing just the available window size must also recalculate panel width.
                stage.layoutParams = LinearLayout.LayoutParams(dp(activity, 280), dp(activity, 480))
            }
            awaitBrowserLayout(scenario)
            scenario.onActivity { activity ->
                val tools = panel(activity)
                assertTrue("After resize: panel x=${tools.x}, width=${tools.width}, stage width=${browserStage(activity).width}", tools.x + tools.width <= browserStage(activity).width)
            }
        }
    }

    @Test
    fun returningToAnOlderTabResumesItsAnimation() {
        requireProfiles()
        ActivityScenario.launch<BrowserActivity>(browserIntent()).use { scenario ->
            lateinit var first: WebView
            scenario.onActivity { activity ->
                first = webViews(activity).single()
                first.loadDataWithBaseURL(localUrl("animation"), "<html><title>Animation</title><body>Animation<script>window.ticks=0;function tick(){window.ticks++;requestAnimationFrame(tick)}requestAnimationFrame(tick)</script></body></html>", "text/html", "UTF-8", null)
            }
            waitUntil { frameCount(first) > 2 }
            scenario.moveToState(Lifecycle.State.CREATED)
            instrumentation.runOnMainSync {
                BrowserSessions.open(first.context, spaceId, localUrl("second"), BrowserActivity.COMMAND_OPEN_TAB)
            }
            waitUntil {
                var count = 0
                scenario.onActivity { count = webViews(it).size }
                count == 2
            }
            scenario.onActivity { activity ->
                findDescription(activity.window.decorView, "打开浏览器工具")!!.performClick()
                val title = descendants(activity.window.decorView).filterIsInstance<TextView>().first { it.text.toString() == "Animation" }
                (title.parent as View).performClick()
                assertEquals(View.VISIBLE, first.visibility)
            }
            val before = frameCount(first)
            waitUntil { frameCount(first) > before + 2 }
        }
    }

    private fun browserIntent(url: String? = null) = Intent(context, BrowserActivity::class.java).apply {
        action = BrowserActivity.ACTION_BROWSER
        data = Uri.parse("multichrome://space/$spaceId")
        putExtra(BrowserActivity.EXTRA_SPACE_ID, spaceId)
        putExtra(BrowserActivity.EXTRA_COMMAND, if (url == null) BrowserActivity.COMMAND_OPEN_SPACE else BrowserActivity.COMMAND_OPEN_TAB)
        if (url != null) putExtra(BrowserActivity.EXTRA_URL, url)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NEW_DOCUMENT)
    }

    private fun localUrl(path: String) = "http://127.0.0.1:${localServer.localPort}/$path"

    private fun awaitBrowserLayout(scenario: ActivityScenario<BrowserActivity>) {
        // The first frame lays out the resized parent, whose listener posts panel positioning.
        // The second frame applies the resulting panel size. Queue idleness alone covers neither.
        repeat(2) {
            val drawn = CountDownLatch(1)
            scenario.onActivity { activity ->
                val stage = browserStage(activity)
                stage.post {
                    stage.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
                        override fun onPreDraw(): Boolean {
                            stage.viewTreeObserver.removeOnPreDrawListener(this)
                            drawn.countDown()
                            return true
                        }
                    })
                    stage.invalidate()
                }
            }
            assertTrue("Browser layout did not reach pre-draw", drawn.await(10, TimeUnit.SECONDS))
        }
    }

    private fun requireProfiles() {
        var supported = false
        instrumentation.runOnMainSync { supported = BrowserProfiles.isSupported() }
        assertTrue("The emulator WebView must support MULTI_PROFILE; do not silently skip browser tests", supported)
    }

    private fun frameCount(web: WebView): Int {
        val done = CountDownLatch(1)
        var value = 0
        instrumentation.runOnMainSync {
            web.evaluateJavascript("window.ticks || 0") { result ->
                value = result.toIntOrNull() ?: 0
                done.countDown()
            }
        }
        assertTrue("JavaScript evaluation timed out", done.await(5, TimeUnit.SECONDS))
        return value
    }

    private fun waitUntil(condition: () -> Boolean) {
        val deadline = SystemClock.uptimeMillis() + 10_000
        while (SystemClock.uptimeMillis() < deadline) {
            if (condition()) return
            SystemClock.sleep(50)
        }
        assertTrue("Condition did not become true within 10 seconds", condition())
    }

    private fun descendants(view: View): List<View> = listOf(view) +
        if (view is ViewGroup) (0 until view.childCount).flatMap { descendants(view.getChildAt(it)) } else emptyList()
    private fun webViews(activity: BrowserActivity) = descendants(activity.window.decorView).filterIsInstance<WebView>()
    private fun browserStage(activity: BrowserActivity) = (webViews(activity).first().parent as View).parent as FrameLayout
    private fun findDescription(root: View, description: String) = descendants(root).firstOrNull { it.contentDescription?.toString() == description }
    private fun panel(activity: BrowserActivity) = findDescription(activity.window.decorView, "浏览器工具面板") as ScrollView
    private fun dp(context: Context, value: Int) = (value * context.resources.displayMetrics.density).toInt()
}
