package io.github.nonegustavo.fitness

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.KeyEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.core.content.ContextCompat

/**
 * The panel the side handle opens: a full-screen window over any app, holding a WebView of its own with the
 * web app's painel.html (src/panel). Its files come from the app's own bridge, so the page has the app's
 * origin, and with it the app's database and sign-in. The page draws the dimmed screen and the sheet itself;
 * the window only gives it the whole screen and the system bars' sizes.
 *
 * The WebView is made when the panel first opens and kept a while after it closes, so it reopens at once;
 * then it's thrown away, and costs nothing. All on the main thread.
 */
object EdgePanel {
    /** How long a closed panel stays ready to reopen at once. */
    private const val KEEP_MS = 10 * 60_000L

    private val apps = mapOf(
        "fitness" to null,
        "nonecash" to "io.github.nonegustavo.nonecash",
        "nonetask" to "io.github.nonegustavo.nonetask",
    )

    private val main = Handler(Looper.getMainLooper())
    private var root: Root? = null
    private var web: WebView? = null
    private var windows: WindowManager? = null
    private var homeWatch: BroadcastReceiver? = null
    private var appContext: Context? = null
    private val throwAway = Runnable { destroyNow() }

    var isOpen = false
        private set

    /** Makes the panel's page ahead of opening it (a finger on the handle), if it isn't there yet. */
    fun prepare(context: Context) {
        val app = context.applicationContext
        if (root != null) return
        val bridge = EdgePanelPlugin.bridge ?: return
        appContext = app
        root = build(app, bridge.appUrl)
        main.removeCallbacks(throwAway)
        main.postDelayed(throwAway, KEEP_MS)
    }

    /** Throws away a kept page, so the next opening makes it again (the colors changed). */
    fun forget() {
        if (!isOpen) destroyNow()
    }

    fun open(context: Context) {
        val app = context.applicationContext
        appContext = app
        if (isOpen) return
        val bridge = EdgePanelPlugin.bridge ?: return
        if (!Settings.canDrawOverlays(app)) return
        main.removeCallbacks(throwAway)

        val reused = root != null
        val view = root ?: build(app, bridge.appUrl).also { root = it }
        val manager = windows ?: EdgeHandle.overlayContext(app).getSystemService(WindowManager::class.java).also { windows = it }
        try {
            manager.addView(view, layout())
        } catch (error: RuntimeException) {
            return
        }
        isOpen = true
        EdgeHandle.hide()
        watchHome(app)
        if (reused) web?.evaluateJavascript("window.panelOpened && window.panelOpened()", null)
        view.listenForBack()
    }

    /** Closes the panel at once (the page plays its way out first when it closes itself). */
    fun close(context: Context) {
        if (!isOpen) return
        val app = context.applicationContext
        val view = root
        root?.stopListeningForBack()
        try {
            if (view != null) windows?.removeView(view)
        } catch (error: RuntimeException) {
            // Already gone.
        }
        isOpen = false
        unwatchHome(app)
        main.removeCallbacks(throwAway)
        main.postDelayed(throwAway, KEEP_MS)
        // What the panel changed in the app's database goes to the server now, not at the next wake.
        BackgroundService.wakeNow()
        EdgeHandle.refresh(app)
    }

    /** The app's page is going away, and the panel's files with it. */
    fun destroy(context: Context) {
        close(context)
        destroyNow()
    }

    private fun destroyNow() {
        main.removeCallbacks(throwAway)
        if (isOpen) return
        web?.destroy()
        web = null
        root = null
    }

    private fun layout() = WindowManager.LayoutParams(
        WindowManager.LayoutParams.MATCH_PARENT,
        WindowManager.LayoutParams.MATCH_PARENT,
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
        PixelFormat.TRANSLUCENT,
    ).apply {
        title = "NoneFit: painel"
        softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Over the system bars too, so the whole screen is dimmed; the page keeps clear of them itself.
            fitInsetsTypes = 0
            layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun build(app: Context, appUrl: String): Root {
        val style = when (EdgePanelPlugin.theme(app)) {
            "light" -> R.style.PanelLight
            "system" -> R.style.PanelSystem
            else -> R.style.PanelDark
        }
        // The WebView tells the page light or dark (prefers-color-scheme) from its context's theme.
        val context = ContextThemeWrapper(EdgeHandle.overlayContext(app), style)
        val view = WebView(context).apply {
            setBackgroundColor(Color.TRANSPARENT)
            overScrollMode = View.OVER_SCROLL_NEVER
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            addJavascriptInterface(Page(app), "nonePanel")
            webViewClient = Files()
        }
        web = view
        val frame = Root(context)
        frame.addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        view.loadUrl(appUrl.trimEnd('/') + "/painel.html")
        return frame
    }

    /** Back closes the panel (through the page, which plays its way out). */
    private fun back() {
        val page = web
        if (page == null) {
            appContext?.let { close(it) }
            return
        }
        page.evaluateJavascript("window.panelBack ? window.panelBack() : ''") { answer ->
            if (!answer.contains("handled")) appContext?.let { close(it) }
        }
    }

    /** The page learns the system bars' and keyboard's sizes, in CSS pixels. */
    private fun sendInsets(view: View, insets: WindowInsets) {
        val density = view.resources.displayMetrics.density
        val top: Int
        val bottom: Int
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val keyboard = insets.getInsets(WindowInsets.Type.ime())
            top = bars.top
            bottom = maxOf(bars.bottom, keyboard.bottom)
        } else {
            @Suppress("DEPRECATION")
            top = insets.systemWindowInsetTop
            @Suppress("DEPRECATION")
            bottom = insets.systemWindowInsetBottom
        }
        web?.evaluateJavascript(
            "document.documentElement.style.setProperty('--panel-top','${top / density}px');" +
                "document.documentElement.style.setProperty('--panel-bottom','${bottom / density}px')",
            null,
        )
    }

    /** Home leaves the panel behind: it closes with it. */
    private fun watchHome(app: Context) {
        if (homeWatch != null) return
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                val reason = intent.getStringExtra("reason")
                if (reason == "homekey" || reason == "recentapps") close(app)
            }
        }
        try {
            @Suppress("DEPRECATION")
            ContextCompat.registerReceiver(app, receiver, IntentFilter(Intent.ACTION_CLOSE_SYSTEM_DIALOGS), ContextCompat.RECEIVER_EXPORTED)
            homeWatch = receiver
        } catch (error: RuntimeException) {
            // Not delivered on this phone: the panel then stays until closed.
        }
    }

    private fun unwatchHome(app: Context) {
        val receiver = homeWatch ?: return
        homeWatch = null
        try {
            app.unregisterReceiver(receiver)
        } catch (error: RuntimeException) {
            // Already gone.
        }
    }

    /** Opens a link of one of the three apps, only in that app. */
    private fun openLink(app: Context, url: String): Boolean {
        val uri = Uri.parse(url)
        val scheme = uri.scheme ?: return false
        if (!apps.containsKey(scheme) || uri.host != "app") return false
        val intent = Intent(Intent.ACTION_VIEW, uri)
            .setPackage(apps[scheme] ?: app.packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            app.startActivity(intent)
            true
        } catch (error: ActivityNotFoundException) {
            false
        } catch (error: SecurityException) {
            false
        }
    }

    /** `window.nonePanel` in the page. Called off the main thread. */
    private class Page(private val app: Context) {
        @JavascriptInterface
        fun close() {
            main.post { close(app) }
        }

        @JavascriptInterface
        fun open(url: String): Boolean {
            var opened = false
            val latch = java.util.concurrent.CountDownLatch(1)
            main.post {
                opened = openLink(app, url)
                if (opened) close(app)
                latch.countDown()
            }
            latch.await(2, java.util.concurrent.TimeUnit.SECONDS)
            return opened
        }

        @JavascriptInterface
        fun side(): String = EdgePanelPlugin.side(app)
    }

    /** The app's files, as its own WebView gets them; anything else from the network. */
    private class Files : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            EdgePanelPlugin.bridge?.localServer?.shouldInterceptRequest(request)

        /** The page doesn't go anywhere else: links to the apps go through `nonePanel.open`. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val appUrl = EdgePanelPlugin.bridge?.appUrl ?: return true
            return !request.url.toString().startsWith(appUrl)
        }

        /** The bars' sizes again, now that the page is there to take them. */
        override fun onPageFinished(view: WebView, url: String) {
            root?.requestApplyInsets()
        }
    }

    /** The window's root: Back, and the bars' sizes for the page. */
    private class Root(context: Context) : FrameLayout(context) {
        private var backCallback: Any? = null

        init {
            setOnApplyWindowInsetsListener { view, insets ->
                sendInsets(view, insets)
                insets
            }
        }

        fun listenForBack() {
            requestApplyInsets()
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
            post {
                val dispatcher = findOnBackInvokedDispatcher() ?: return@post
                val callback = OnBackInvokedCallback { back() }
                dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
                backCallback = callback
            }
        }

        fun stopListeningForBack() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
            val callback = backCallback as? OnBackInvokedCallback ?: return
            backCallback = null
            findOnBackInvokedDispatcher()?.unregisterOnBackInvokedCallback(callback)
        }

        /** Before Android 13, and where the callback above isn't used, Back comes as a key. */
        override fun dispatchKeyEvent(event: KeyEvent): Boolean {
            if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                if (event.action == KeyEvent.ACTION_UP) back()
                return true
            }
            return super.dispatchKeyEvent(event)
        }
    }
}
