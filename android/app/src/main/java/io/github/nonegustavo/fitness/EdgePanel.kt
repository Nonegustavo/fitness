package io.github.nonegustavo.fitness

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Base64
import android.view.ContextThemeWrapper
import android.view.HapticFeedbackConstants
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
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * The panel the side handle opens: a full-screen window over any app, holding a WebView of its own with the
 * web app's painel.html (src/panel). Its files come from the app's own bridge, so the page has the app's
 * origin, and with it the app's database and sign-in. The page draws the dimmed screen and the sheet itself;
 * the window only gives it the whole screen and the system bars' sizes.
 *
 * The WebView is made when the panel first opens and kept a while after it closes, so it reopens at once;
 * then it's thrown away, and costs nothing. Kept, it's suspended like any hidden page, and lets go of the
 * database meanwhile (src/db/suspend.ts). All on the main thread.
 *
 * While the panel is in use the app's own page stays awake behind it (BackgroundPlugin), so the workout's
 * notification, the rest and the sync follow what's done here.
 */
object EdgePanel {
    /** How long a closed panel stays ready to reopen at once. */
    private const val KEEP_MS = 10 * 60_000L

    private val apps = mapOf(
        "fitness" to null,
        "nonecash" to "io.github.nonegustavo.nonecash",
        "nonetask" to "io.github.nonegustavo.nonetask",
        "nonenote" to "io.github.nonegustavo.nonenote",
    )

    private val main = Handler(Looper.getMainLooper())
    private var root: Root? = null
    private var web: WebView? = null
    private var windows: WindowManager? = null
    private var phoneWatch: BroadcastReceiver? = null
    private var appContext: Context? = null
    private val throwAway = Runnable { destroyNow() }

    /** The open page is out of date: it goes away as the panel closes. */
    private var stale = false
    private var screenOn = true

    var isOpen = false
        private set

    /** Open, with the phone's screen on. */
    val inUse: Boolean
        get() = isOpen && screenOn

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

    /** The finger let go without opening the panel: the page made for it rests, as a closed panel's does. */
    fun rest() {
        if (!isOpen) web?.onPause()
    }

    /** Throws away the page, so the next opening makes it again (the colors changed, or the app was updated). */
    fun forget() {
        if (isOpen) stale = true else destroyNow()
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
        screenOn = true
        web?.onResume()
        watchPhone(app)
        BackgroundPlugin.page?.updateAwake()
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
        unwatchPhone(app)
        main.removeCallbacks(throwAway)
        if (stale) destroyNow() else main.postDelayed(throwAway, KEEP_MS)
        // The WebView gives the app's page one more minute, enough for it to send the last changes.
        BackgroundPlugin.page?.updateAwake()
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
        stale = false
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
        // On the way in there may be no page yet: it gets them once loaded.
        web?.evaluateJavascript(
            "(function (page) { if (!page) return; " +
                "page.style.setProperty('--panel-top', '${top / density}px'); " +
                "page.style.setProperty('--panel-bottom', '${bottom / density}px') })(document.documentElement)",
            null,
        )
    }

    /**
     * Home leaves the panel behind: it closes with it. With the phone's screen off the panel stays, for when
     * it's back on, but the app's page rests.
     */
    private fun watchPhone(app: Context) {
        if (phoneWatch != null) return
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                when (intent.action) {
                    Intent.ACTION_SCREEN_ON, Intent.ACTION_SCREEN_OFF -> {
                        screenOn = intent.action == Intent.ACTION_SCREEN_ON
                        BackgroundPlugin.page?.updateAwake()
                    }
                    else -> {
                        val reason = intent.getStringExtra("reason")
                        if (reason == "homekey" || reason == "recentapps") close(app)
                    }
                }
            }
        }
        try {
            @Suppress("DEPRECATION")
            val events = IntentFilter(Intent.ACTION_CLOSE_SYSTEM_DIALOGS).apply {
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_SCREEN_OFF)
            }
            ContextCompat.registerReceiver(app, receiver, events, ContextCompat.RECEIVER_EXPORTED)
            phoneWatch = receiver
        } catch (error: RuntimeException) {
            // Not delivered on this phone: the panel then stays until closed.
        }
    }

    private fun unwatchPhone(app: Context) {
        val receiver = phoneWatch ?: return
        phoneWatch = null
        try {
            app.unregisterReceiver(receiver)
        } catch (error: RuntimeException) {
            // Already gone.
        }
    }

    /** Opens a link of one of the four apps, only in that app. */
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

    /** Opens another app of the phone as from its icon (the "Aplicativos" widget). */
    private fun launchApp(app: Context, id: String): Boolean {
        val intent = app.packageManager.getLaunchIntentForPackage(id) ?: return false
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try {
            app.startActivity(intent)
            true
        } catch (error: ActivityNotFoundException) {
            false
        } catch (error: SecurityException) {
            false
        }
    }

    /** The apps the launcher shows (manifest's <queries>), one per package. */
    private fun launcherApps(app: Context): String {
        val manager = app.packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val seen = HashSet<String>()
        val list = JSONArray()
        for (info in manager.queryIntentActivities(launcher, 0)) {
            val id = info.activityInfo?.packageName ?: continue
            if (!seen.add(id)) continue
            list.put(JSONObject().put("id", id).put("label", info.loadLabel(manager).toString()))
        }
        return list.toString()
    }

    /** An app's icon as a small PNG data URL; "" when there's none. */
    private fun iconOf(app: Context, id: String): String = try {
        val drawable = app.packageManager.getApplicationIcon(id)
        val size = 96
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        drawable.setBounds(0, 0, size, size)
        drawable.draw(Canvas(bitmap))
        val bytes = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes)
        bitmap.recycle()
        "data:image/png;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
    } catch (error: Exception) {
        ""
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

        /** The schemes `open` takes, comma separated, so the page knows what this APK opens. */
        @JavascriptInterface
        fun schemes(): String = apps.keys.joinToString(",")

        /** The phone's apps, as JSON `[{ id, label }]`. */
        @JavascriptInterface
        fun apps(): String = launcherApps(app)

        @JavascriptInterface
        fun appIcon(id: String): String = iconOf(app, id)

        /** Opens another app and closes the panel; false when it didn't open. */
        @JavascriptInterface
        fun launch(id: String): Boolean {
            var opened = false
            val latch = java.util.concurrent.CountDownLatch(1)
            main.post {
                opened = launchApp(app, id)
                if (opened) close(app)
                latch.countDown()
            }
            latch.await(2, java.util.concurrent.TimeUnit.SECONDS)
            return opened
        }

        /** A light tap under the finger, for something done in the page. */
        @JavascriptInterface
        fun tap() {
            main.post { web?.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK) }
        }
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
