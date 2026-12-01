package com.multichrome.android

import android.app.DownloadManager
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Message
import org.json.JSONArray
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.DownloadListener
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.WindowCompat
import androidx.core.view.ViewCompat
import androidx.core.graphics.Insets
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.multichrome.android.browser.BrowserProfiles
import com.multichrome.android.browser.BrowserSessions
import com.multichrome.android.browser.ExternalNavigation
import com.multichrome.android.data.InputValidation

class BrowserActivity : ComponentActivity() {
    private data class Tab(val id: Int, val webView: WebView, var title: String, var savedUrl: String? = null, var resumed: Boolean = true)

    private lateinit var spaceId: String
    private lateinit var profileName: String
    private lateinit var tabStrip: LinearLayout
    private lateinit var tabScroll: HorizontalScrollView
    private lateinit var browserStage: FrameLayout
    private lateinit var pageHost: FrameLayout
    private lateinit var address: EditText
    private lateinit var status: TextView
    private lateinit var controlsOverlay: FrameLayout
    private lateinit var controlsPanel: LinearLayout
    private lateinit var controlsViewport: ScrollView
    private lateinit var controlsFab: TextView
    private lateinit var picker: ActivityResultLauncher<Intent>
    private val tabs = mutableListOf<Tab>()
    private var nextTabId = 1
    private var activeTabId = -1
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var tabsDestroyed = false
    private var restoringTabs = false
    private var controlsExpanded = false
    private var browserResumed = false
    private var sessionReady = false
    private var closingBrowser = false
    private var fabPlaced = false
    private var safeInsets = Insets.NONE

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        spaceId = intent.getStringExtra(EXTRA_SPACE_ID).orEmpty()
        try {
            spaceId = InputValidation.id(spaceId, "账号空间 ID")
        } catch (error: Exception) {
            Toast.makeText(this, error.message ?: "账号空间无效", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        if (!BrowserProfiles.isSupported()) {
            Toast.makeText(this, BrowserProfiles.UNSUPPORTED_MESSAGE, Toast.LENGTH_LONG).show()
            finish()
            return
        }
        profileName = BrowserProfiles.name(spaceId)
        picker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = pendingFileCallback
            pendingFileCallback = null
            if (callback != null) {
                val uris = if (result.resultCode == RESULT_OK) {
                    result.data?.let { data ->
                        data.clipData?.let { clip -> (0 until clip.itemCount).map { clip.getItemAt(it).uri }.toTypedArray() }
                            ?: data.data?.let { arrayOf(it) }
                    }
                } else null
                callback.onReceiveValue(uris)
            }
        }
        buildBrowserUi()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    ViewCompat.getRootWindowInsets(browserStage)?.isVisible(WindowInsetsCompat.Type.ime()) == true ->
                        WindowInsetsControllerCompat(window, browserStage).hide(WindowInsetsCompat.Type.ime())
                    controlsExpanded -> collapseFloatingControls()
                    currentTab()?.webView?.canGoBack() == true -> currentTab()?.webView?.goBack()
                    else -> closeBrowserAndReturn()
                }
            }
        })
        BrowserSessions.register(this, spaceId)
        try {
            restoreSession(intent, savedInstanceState)
            sessionReady = true
            consumeOpenCommand()
            persistTabs()
        } catch (error: Exception) {
            BrowserSessions.unregister(this, spaceId)
            Toast.makeText(this, error.message ?: BrowserProfiles.UNSUPPORTED_MESSAGE, Toast.LENGTH_LONG).show()
            finish()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val requestedSpace = intent.getStringExtra(EXTRA_SPACE_ID)
        if (requestedSpace != spaceId || closingBrowser || tabsDestroyed) return
        setIntent(intent)
        val url = intent.getStringExtra(EXTRA_URL)
        try {
            when (intent.getStringExtra(EXTRA_COMMAND)) {
                COMMAND_OPEN_TAB -> if (!url.isNullOrBlank()) addTab(url, makeActive = true)
                COMMAND_OPEN_SPACE -> if (tabs.isEmpty()) restoreSession(intent, null)
            }
        } catch (error: Exception) {
            Toast.makeText(this, error.message ?: "无法打开网页", Toast.LENGTH_LONG).show()
        } finally {
            consumeOpenCommand()
        }
    }

    override fun onResume() {
        super.onResume()
        browserResumed = true
        enterFullscreen()
        syncTabLifecycles()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) enterFullscreen()
    }

    override fun onPause() {
        browserResumed = false
        syncTabLifecycles()
        persistTabs()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        persistTabs()
        outState.putInt(STATE_ACTIVE_TAB, tabs.indexOfFirst { it.id == activeTabId })
        super.onSaveInstanceState(outState)
    }

    fun closeImmediately(preserveTabs: Boolean = false) {
        if (closingBrowser) return
        if (preserveTabs) persistTabs()
        else if (::profileName.isInitialized) clearSavedTabs(this, spaceId)
        closingBrowser = true
        controlsExpanded = false
        destroyTabs()
        finish()
    }

    override fun onDestroy() {
        persistTabs()
        destroyTabs()
        if (::spaceId.isInitialized) BrowserSessions.unregister(this, spaceId)
        super.onDestroy()
    }

    private fun buildBrowserUi() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
        }
        tabScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            setBackgroundColor(Color.rgb(247, 248, 246))
        }
        tabStrip = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(dp(6), 0, dp(6), dp(6)) }
        tabScroll.addView(tabStrip)

        browserStage = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
        pageHost = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
        browserStage.addView(pageHost, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        status = TextView(this).apply {
            textSize = 11f
            setTextColor(Color.rgb(104, 122, 91))
            setPadding(dp(12), dp(8), dp(12), dp(8))
            text = "应用内浏览器 · 该空间的标签共享登录状态"
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
        }
        buildFloatingControls()
        root.addView(browserStage, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(browserStage) { _, insets ->
            safeInsets = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            val keyboardBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            val pageParams = pageHost.layoutParams as FrameLayout.LayoutParams
            if (pageParams.bottomMargin != keyboardBottom) {
                pageParams.bottomMargin = keyboardBottom
                pageHost.layoutParams = pageParams
            }
            positionControlsPanel()
            insets
        }
        ViewCompat.requestApplyInsets(browserStage)
        enterFullscreen()
    }

    private fun enterFullscreen() {
        WindowInsetsControllerCompat(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    private fun buildFloatingControls() {
        controlsOverlay = FrameLayout(this).apply {
            clipChildren = false
            clipToPadding = false
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
        }

        controlsPanel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), dp(10), dp(10), dp(10))
            background = android.graphics.drawable.GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = dp(16).toFloat()
                setStroke(dp(1), Color.rgb(226, 233, 222))
            }
            elevation = dp(12).toFloat()
        }
        controlsViewport = ScrollView(this).apply {
            contentDescription = "浏览器工具面板"
            isFillViewport = false
            isVerticalScrollBarEnabled = true
            elevation = dp(12).toFloat()
            visibility = View.GONE
            addView(controlsPanel, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }

        address = EditText(this).apply {
            setSingleLine(true)
            textSize = 16f
            hint = "输入网址或搜索内容"
            imeOptions = EditorInfo.IME_ACTION_GO
            setSelectAllOnFocus(true)
            setPadding(dp(12), 0, dp(12), 0)
            background = android.graphics.drawable.GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = dp(10).toFloat()
                setStroke(dp(1), Color.rgb(220, 228, 216))
            }
            contentDescription = "网址和搜索内容"
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                    navigateFromAddress()
                    collapseFloatingControls()
                    true
                } else false
            }
        }
        val addressRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        addressRow.addView(address, LinearLayout.LayoutParams(0, dp(52), 1f))
        addressRow.addView(controlButton("转到", "在当前标签打开网址") { navigateFromAddress(); collapseFloatingControls() }, LinearLayout.LayoutParams(dp(58), dp(52)).apply { marginStart = dp(6) })
        addressRow.addView(controlButton("＋", "新建标签") { addTab(null, makeActive = true); collapseFloatingControls() }, LinearLayout.LayoutParams(dp(52), dp(52)).apply { marginStart = dp(4) })
        controlsPanel.addView(addressRow)

        val actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        actionRow.addView(controlButton("管理", "关闭浏览器并返回 MultiChrome 管理界面") { closeBrowserAndReturn() }, weightedControlParams())
        actionRow.addView(controlButton("后退", "网页后退") { currentTab()?.webView?.let { if (it.canGoBack()) it.goBack() } }, weightedControlParams())
        actionRow.addView(controlButton("前进", "网页前进") { currentTab()?.webView?.let { if (it.canGoForward()) it.goForward() } }, weightedControlParams())
        actionRow.addView(controlButton("刷新", "刷新网页") { currentTab()?.webView?.reload() }, weightedControlParams())
        controlsPanel.addView(actionRow, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(54)).apply { topMargin = dp(6) })
        controlsPanel.addView(tabScroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)).apply { topMargin = dp(6) })
        controlsPanel.addView(status, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(2) })

        controlsOverlay.addView(controlsViewport, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        controlsFab = TextView(this).apply {
            text = "☰"
            textSize = 24f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            background = android.graphics.drawable.GradientDrawable().apply {
                setColor(Color.rgb(36, 91, 71))
                shape = android.graphics.drawable.GradientDrawable.OVAL
            }
            elevation = dp(10).toFloat()
            contentDescription = "打开浏览器工具"
            isClickable = true
            isFocusable = true
            setOnClickListener { if (controlsExpanded) collapseFloatingControls() else expandFloatingControls() }
        }
        val fabParams = FrameLayout.LayoutParams(dp(58), dp(58))
        controlsOverlay.addView(controlsFab, fabParams)
        controlsOverlay.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            positionControlsPanel()
        }
        controlsPanel.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> positionControlsPanel() }
        installDragBehavior()
        browserStage.addView(controlsOverlay, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun weightedControlParams() = LinearLayout.LayoutParams(0, dp(52), 1f).apply {
        marginEnd = dp(3)
    }

    private fun controlButton(label: String, description: String, action: () -> Unit) = Button(this).apply {
        text = label
        contentDescription = description
        textSize = 14f
        isAllCaps = false
        minWidth = dp(48)
        minimumWidth = dp(48)
        minHeight = dp(48)
        minimumHeight = dp(48)
        setPadding(dp(5), 0, dp(5), 0)
        setOnClickListener { action() }
    }

    private fun installDragBehavior() {
        var downX = 0f
        var downY = 0f
        var startX = 0f
        var startY = 0f
        var dragging = false
        val touchSlop = ViewConfiguration.get(this).scaledTouchSlop
        controlsFab.setOnTouchListener { view, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    downY = event.rawY
                    startX = view.x
                    startY = view.y
                    dragging = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val deltaX = event.rawX - downX
                    val deltaY = event.rawY - downY
                    if (!dragging && (kotlin.math.abs(deltaX) > touchSlop || kotlin.math.abs(deltaY) > touchSlop)) dragging = true
                    if (dragging) {
                        view.x = startX + deltaX
                        view.y = startY + deltaY
                        positionControlsPanel()
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!dragging) view.performClick()
                    true
                }
                MotionEvent.ACTION_CANCEL -> true
                else -> false
            }
        }
    }

    private fun expandFloatingControls() {
        controlsExpanded = true
        controlsViewport.visibility = View.VISIBLE
        controlsFab.text = "×"
        controlsFab.contentDescription = "关闭浏览器工具"
        positionControlsPanel()
    }

    private fun collapseFloatingControls() {
        controlsExpanded = false
        controlsViewport.visibility = View.GONE
        address.clearFocus()
        WindowInsetsControllerCompat(window, browserStage).hide(WindowInsetsCompat.Type.ime())
        controlsFab.text = "☰"
        controlsFab.contentDescription = "打开浏览器工具"
    }

    private fun positionControlsPanel() {
        controlsOverlay.post {
            if (isDestroyed || controlsOverlay.width == 0 || controlsFab.width == 0) return@post
            val margin = dp(8)
            val gap = dp(10)
            val left = safeInsets.left + margin
            val top = safeInsets.top + margin
            val right = (controlsOverlay.width - safeInsets.right - margin).coerceAtLeast(left + 1)
            val bottom = (controlsOverlay.height - safeInsets.bottom - margin).coerceAtLeast(top + 1)
            val maxFabX = (right - controlsFab.width).coerceAtLeast(left)
            val maxFabY = (bottom - controlsFab.height).coerceAtLeast(top)
            if (!fabPlaced) {
                controlsFab.x = (maxFabX - margin).coerceAtLeast(left).toFloat()
                controlsFab.y = (maxFabY - gap).coerceAtLeast(top).toFloat()
                fabPlaced = true
            }
            controlsFab.x = controlsFab.x.coerceIn(left.toFloat(), maxFabX.toFloat())
            controlsFab.y = controlsFab.y.coerceIn(top.toFloat(), maxFabY.toFloat())
            if (!controlsExpanded) return@post

            val above = (controlsFab.y - gap - top).toInt().coerceAtLeast(0)
            val below = (bottom - controlsFab.y - controlsFab.height - gap).toInt().coerceAtLeast(0)
            val before = (controlsFab.x - gap - left).toInt().coerceAtLeast(0)
            val after = (right - controlsFab.x - controlsFab.width - gap).toInt().coerceAtLeast(0)
            // On a short landscape window, put the scrollable panel beside the button.
            val beside = maxOf(above, below) < dp(120) && maxOf(before, after) >= dp(180)
            val width = minOf(dp(348), if (beside) maxOf(before, after) else right - left).coerceAtLeast(1)
            controlsPanel.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
            val height = minOf(controlsPanel.measuredHeight, if (beside) bottom - top else maxOf(above, below)).coerceAtLeast(1)
            val params = controlsViewport.layoutParams as FrameLayout.LayoutParams
            if (params.width != width || params.height != height) {
                params.width = width
                params.height = height
                controlsViewport.layoutParams = params
            }
            controlsViewport.x = if (beside) {
                if (before >= after) controlsFab.x - gap - width else controlsFab.x + controlsFab.width + gap
            } else (controlsFab.x + controlsFab.width - width).coerceIn(left.toFloat(), (right - width).toFloat())
            controlsViewport.y = if (beside) {
                controlsFab.y.coerceIn(top.toFloat(), (bottom - height).toFloat())
            } else if (above >= below) controlsFab.y - gap - height else controlsFab.y + controlsFab.height + gap
        }
    }

    private fun closeBrowserAndReturn() {
        if (isFinishing || closingBrowser) return
        collapseFloatingControls()
        startActivity(Intent(this, MainActivity::class.java).apply {
            action = Intent.ACTION_MAIN
            addCategory(Intent.CATEGORY_LAUNCHER)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        })
        BrowserSessions.closeSpace(this, spaceId, preserveTabs = false)
    }

    private fun addTab(initialUrl: String?, makeActive: Boolean): WebView {
        val normalizedInitialUrl = initialUrl?.takeIf(String::isNotBlank)?.let(InputValidation::url)
        val webView = WebView(this)
        try {
            BrowserProfiles.attach(webView, spaceId)
        } catch (error: Exception) {
            webView.destroy()
            throw error
        }
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
        }
        webView.setDownloadListener(DownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            download(url, userAgent, contentDisposition, mimeType)
        })
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                routeUrl(request.url, request.isForMainFrame && request.hasGesture())
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                tabs.firstOrNull { it.webView === view }?.savedUrl = url?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
                if (!restoringTabs) persistTabs()
                if (activeTabId == tabs.firstOrNull { it.webView === view }?.id) {
                    address.setText(url.orEmpty())
                    status.text = "正在加载…"
                }
            }
            override fun onPageFinished(view: WebView, url: String?) {
                val tab = tabs.firstOrNull { it.webView === view } ?: return
                tab.savedUrl = url?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
                if (!restoringTabs) persistTabs()
                if (tab.id == activeTabId) {
                    address.setText(url.orEmpty())
                    status.text = view.title?.takeIf(String::isNotBlank) ?: "页面已加载"
                    updateTabButtons()
                }
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) status.text = "网页加载失败：${error.description}"
            }
            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: android.net.http.SslError) {
                handler.cancel()
                Toast.makeText(this@BrowserActivity, "证书校验失败，已停止打开此页面。", Toast.LENGTH_LONG).show()
            }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                removeTab(view)
                Toast.makeText(this@BrowserActivity, "网页进程已退出，请重新打开该标签。", Toast.LENGTH_LONG).show()
                return true
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onReceivedTitle(view: WebView, title: String?) {
                val tab = tabs.firstOrNull { it.webView === view } ?: return
                tab.title = title?.takeIf(String::isNotBlank)?.take(40) ?: "新标签"
                renderTabs()
            }
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                if (activeTabId == tabs.firstOrNull { it.webView === view }?.id && newProgress < 100) {
                    status.text = "正在加载 $newProgress%"
                }
            }
            override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
                if (!isUserGesture || isFinishing) return false
                val popup = addTab(null, makeActive = true)
                val transport = resultMsg.obj as? WebView.WebViewTransport ?: run {
                    removeTab(popup)
                    return false
                }
                transport.webView = popup
                resultMsg.sendToTarget()
                return true
            }
            override fun onCloseWindow(window: WebView) { removeTab(window) }
            override fun onShowFileChooser(webView: WebView, filePathCallback: ValueCallback<Array<Uri>>, fileChooserParams: FileChooserParams): Boolean {
                if (pendingFileCallback != null) pendingFileCallback?.onReceiveValue(null)
                pendingFileCallback = filePathCallback
                return try {
                    picker.launch(fileChooserParams.createIntent())
                    true
                } catch (_: Exception) {
                    pendingFileCallback = null
                    filePathCallback.onReceiveValue(null)
                    false
                }
            }
        }
        val tab = Tab(nextTabId++, webView, "新标签", normalizedInitialUrl)
        tabs += tab
        pageHost.addView(webView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (makeActive) activate(tab.id) else {
            webView.visibility = View.GONE
            syncTabLifecycles()
        }
        renderTabs()
        if (normalizedInitialUrl != null) webView.loadUrl(normalizedInitialUrl)
        if (!restoringTabs) persistTabs()
        return webView
    }

    private fun navigateFromAddress() {
        val url = try { InputValidation.url(address.text?.toString()) }
        catch (error: Exception) {
            address.error = error.message ?: "请输入有效网址"
            return
        }
        currentTab()?.webView?.loadUrl(url)
        address.clearFocus()
    }

    private fun routeUrl(uri: Uri, allowExternal: Boolean): Boolean {
        val scheme = uri.scheme?.lowercase()
        if (scheme == "http" || scheme == "https") return false
        if (scheme == "about" || scheme == "blob" || scheme == "data") return false
        if (scheme == "javascript" || scheme == "file" || scheme == "content") return true
        if (!allowExternal) return true
        return try {
            val externalIntent = ExternalNavigation.resolve(this, uri)
            if (externalIntent != null) startActivity(externalIntent)
            else Toast.makeText(this, "此链接没有可用的安卓应用。", Toast.LENGTH_SHORT).show()
            true
        } catch (_: Exception) {
            Toast.makeText(this, "无法打开此外部链接。", Toast.LENGTH_SHORT).show()
            true
        }
    }

    private fun download(url: String, userAgent: String?, contentDisposition: String?, mimeType: String?) {
        try {
            val request = DownloadManager.Request(Uri.parse(url)).apply {
                setTitle(URLUtil.guessFileName(url, contentDisposition, mimeType))
                setDescription(Uri.parse(url).host.orEmpty())
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setAllowedOverMetered(true)
                setAllowedOverRoaming(false)
                if (!userAgent.isNullOrBlank()) addRequestHeader("User-Agent", userAgent)
                currentTab()?.webView?.url?.let { addRequestHeader("Referer", it) }
            }
            (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            Toast.makeText(this, "已交给 Android 下载管理器。登录保护的文件可能需要在网页中再次下载。", Toast.LENGTH_LONG).show()
        } catch (_: Exception) {
            Toast.makeText(this, "无法开始下载。", Toast.LENGTH_LONG).show()
        }
    }

    private fun activate(id: Int) {
        val selected = tabs.firstOrNull { it.id == id } ?: return
        activeTabId = id
        tabs.forEach { it.webView.visibility = if (it.id == id) View.VISIBLE else View.GONE }
        syncTabLifecycles()
        address.setText(selected.webView.url.orEmpty())
        status.text = selected.webView.title?.takeIf(String::isNotBlank) ?: "应用内浏览器 · 独立账号空间"
        renderTabs()
        persistTabs()
    }

    private fun syncTabLifecycles() {
        tabs.forEach { tab ->
            val shouldResume = browserResumed && tab.id == activeTabId && !closingBrowser
            if (tab.resumed != shouldResume) {
                if (shouldResume) tab.webView.onResume() else tab.webView.onPause()
                tab.resumed = shouldResume
            }
        }
    }

    private fun renderTabs() {
        if (!::tabStrip.isInitialized) return
        tabStrip.removeAllViews()
        tabs.forEach { tab ->
            val chip = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(10), 0, dp(6), 0)
                setBackgroundColor(if (tab.id == activeTabId) Color.WHITE else Color.rgb(237, 241, 232))
                setOnClickListener { activate(tab.id) }
            }
            val title = TextView(this).apply {
                text = tab.title.take(22)
                textSize = 12f
                setTextColor(Color.rgb(78, 100, 63))
                maxWidth = dp(150)
                maxLines = 1
            }
            chip.addView(title)
            val close = TextView(this).apply {
                text = "×"
                textSize = 16f
                setTextColor(Color.rgb(126, 144, 111))
                gravity = Gravity.CENTER
                minWidth = dp(44)
                minHeight = dp(44)
                setPadding(dp(6), dp(6), dp(6), dp(6))
                setOnClickListener { removeTab(tab.webView) }
            }
            chip.addView(close)
            val params = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(48)).apply { marginEnd = dp(6) }
            tabStrip.addView(chip, params)
        }
        if (::controlsViewport.isInitialized && controlsExpanded) positionControlsPanel()
    }

    private fun updateTabButtons() {
        val tab = currentTab() ?: return
        address.setText(tab.webView.url.orEmpty())
    }

    private fun removeTab(webView: WebView) {
        val index = tabs.indexOfFirst { it.webView === webView }
        if (index < 0) return
        val removed = tabs.removeAt(index)
        pageHost.removeView(removed.webView)
        removed.webView.stopLoading()
        removed.webView.webChromeClient = null
        removed.webView.webViewClient = WebViewClient()
        removed.webView.removeAllViews()
        removed.webView.destroy()
        if (tabs.isEmpty()) {
            closeBrowserAndReturn()
            return
        }
        persistTabs()
        if (removed.id == activeTabId) activate(tabs[minOf(index, tabs.lastIndex)].id) else renderTabs()
    }

    private fun destroyTabs() {
        if (tabsDestroyed) return
        tabsDestroyed = true
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = null
        tabs.toList().forEach { tab ->
            if (::pageHost.isInitialized) pageHost.removeView(tab.webView)
            tab.webView.stopLoading()
            tab.webView.webChromeClient = null
            tab.webView.webViewClient = WebViewClient()
            tab.webView.removeAllViews()
            tab.webView.destroy()
        }
        tabs.clear()
    }

    private fun restoreSession(startIntent: Intent, savedInstanceState: Bundle?) {
        val savedUrls = loadSavedTabs()
        val command = startIntent.getStringExtra(EXTRA_COMMAND) ?: COMMAND_OPEN_SPACE
        val launchUrl = startIntent.getStringExtra(EXTRA_URL)
        restoringTabs = true
        try {
            val activeIndex = savedInstanceState?.getInt(STATE_ACTIVE_TAB, savedUrls.lastIndex)
                ?: getSharedPreferences(TAB_PREFERENCES, MODE_PRIVATE).getInt("$profileName-active", savedUrls.lastIndex)
            savedUrls.forEachIndexed { index, url -> addTab(url, makeActive = index == activeIndex.coerceIn(0, savedUrls.lastIndex)) }
            if (savedUrls.isEmpty()) addTab(launchUrl, makeActive = true)
            else if (savedInstanceState == null && command == COMMAND_OPEN_TAB && !launchUrl.isNullOrBlank()) addTab(launchUrl, makeActive = true)
        } finally {
            restoringTabs = false
        }
        persistTabs()
    }

    private fun loadSavedTabs(): List<String?> {
        val encoded = getSharedPreferences(TAB_PREFERENCES, MODE_PRIVATE).getString(profileName, null) ?: return emptyList()
        return try {
            val array = JSONArray(encoded)
            (0 until array.length()).map { index ->
                val value = array.optString(index, "")
                if (value.isBlank()) null else InputValidation.url(value)
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun persistTabs() {
        if (!::profileName.isInitialized || !sessionReady || restoringTabs || tabsDestroyed || closingBrowser) return
        val array = JSONArray()
        tabs.forEach { tab -> array.put(tab.savedUrl ?: "") }
        getSharedPreferences(TAB_PREFERENCES, MODE_PRIVATE).edit()
            .putString(profileName, array.toString())
            .putInt("$profileName-active", tabs.indexOfFirst { it.id == activeTabId })
            .apply()
    }

    private fun consumeOpenCommand() {
        // An Activity recreation must not replay the command that originally opened it.
        setIntent(Intent(intent).apply {
            putExtra(EXTRA_COMMAND, COMMAND_FOCUS)
            removeExtra(EXTRA_URL)
        })
    }

    private fun currentTab(): Tab? = tabs.firstOrNull { it.id == activeTabId }
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object {
        private const val TAB_PREFERENCES = "browser-tab-sessions"
        private const val STATE_ACTIVE_TAB = "active-tab-index"
        fun clearSavedTabs(context: android.content.Context, spaceId: String) {
            context.getSharedPreferences(TAB_PREFERENCES, MODE_PRIVATE).edit()
                .remove(BrowserProfiles.name(spaceId))
                .remove("${BrowserProfiles.name(spaceId)}-active").apply()
        }
        const val ACTION_BROWSER = "com.multichrome.android.BROWSER"
        const val EXTRA_SPACE_ID = "spaceId"
        const val EXTRA_URL = "url"
        const val EXTRA_COMMAND = "command"
        const val COMMAND_OPEN_SPACE = "open-space"
        const val COMMAND_OPEN_TAB = "open-tab"
        const val COMMAND_FOCUS = "focus"
    }
}
