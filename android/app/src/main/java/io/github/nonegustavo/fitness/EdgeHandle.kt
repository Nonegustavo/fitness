package io.github.nonegustavo.fitness

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.FrameLayout
import kotlin.math.abs

/**
 * The tab on the edge of the screen, over any app (Android's "Exibir sobre outros apps"). A tap, or a pull
 * toward the middle, opens the panel (EdgePanel); a long press and then up or down moves it, and it stays
 * there. It is only a still view in a small window, so it costs nothing while untouched.
 *
 * Shown while it's turned on in Ajustes, the permission is granted, and the app's page exists (it serves the
 * panel); hidden while the app itself is on the screen and while the panel is open. All on the main thread.
 */
object EdgeHandle {
    /** Room for the finger around the bar, on the inner side and above and below it. */
    private const val TOUCH_EXTRA_DP = 14
    private const val TOUCH_MIN_WIDTH_DP = 24
    private const val PULL_DP = 24
    private const val LONG_PRESS_MS = 450L

    /**
     * HyperOS leaves the windows with certain names out of its screenshots, its own bubbles among them (the list
     * is in its screenshot app, com.miui.screenshot). With that name inside its own, the handle stays on the
     * screen and out of the picture. HyperOS also announces each screenshot to the apps, but too late: the
     * picture often came before the handle was gone. On other phones the handle shows in the picture.
     */
    private const val TITLE = "NoneFit: alça (MiuiBubbles)"

    private var view: View? = null
    private var params: WindowManager.LayoutParams? = null
    private var windows: WindowManager? = null
    private var shownSide: String? = null

    fun wanted(context: Context): Boolean =
        EdgePanelPlugin.enabled(context) &&
            Settings.canDrawOverlays(context) &&
            EdgePanelPlugin.bridge != null &&
            !EdgePanelPlugin.onScreen &&
            !EdgePanel.isOpen

    /** Shows or hides the handle as things stand; [rebuild] after the side changed. */
    fun refresh(context: Context, rebuild: Boolean = false) {
        val app = context.applicationContext
        if (rebuild || shownSide != EdgePanelPlugin.side(app)) hide()
        if (wanted(app)) show(app) else hide()
    }

    private fun show(context: Context) {
        if (view != null) return
        val side = EdgePanelPlugin.side(context)
        val windowContext = overlayContext(context)
        val manager = windowContext.getSystemService(WindowManager::class.java)
        val density = windowContext.resources.displayMetrics.density
        val screenHeight = windowContext.resources.displayMetrics.heightPixels
        // Height, thickness and distance from the edge, chosen in Ajustes.
        val size = EdgePanelPlugin.handleSize(context)

        val bar = View(windowContext).apply {
            background = GradientDrawable().apply {
                cornerRadius = size.width * density
                setColor(Color.argb(170, 120, 120, 128))
            }
        }
        val root = FrameLayout(windowContext).apply {
            contentDescription = "Abrir o painel do NoneFit"
            addView(
                bar,
                FrameLayout.LayoutParams((size.width * density).toInt(), (size.height * density).toInt()).apply {
                    gravity = Gravity.CENTER_VERTICAL or (if (side == "left") Gravity.START else Gravity.END)
                    val gap = (size.gap * density).toInt()
                    if (side == "left") marginStart = gap else marginEnd = gap
                },
            )
        }
        val layout = WindowManager.LayoutParams(
            (maxOf(TOUCH_MIN_WIDTH_DP, size.gap + size.width + TOUCH_EXTRA_DP) * density).toInt(),
            ((size.height + TOUCH_EXTRA_DP * 2) * density).toInt(),
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or (if (side == "left") Gravity.START else Gravity.END)
            y = (EdgePanelPlugin.handleY(context) * screenHeight).toInt()
            title = TITLE
        }
        root.setOnTouchListener(Touch(context, root, layout, manager, side == "left", density, screenHeight))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // Keeps the system's back gesture from taking the pull on that strip of the edge (Android allows a
            // small share of the edge; where a phone ignores it, a tap still opens).
            root.addOnLayoutChangeListener { v, _, _, _, _, _, _, _, _ ->
                v.systemGestureExclusionRects = listOf(Rect(0, 0, v.width, v.height))
            }
        }
        try {
            manager.addView(root, layout)
        } catch (error: RuntimeException) {
            // The permission went away in between: nothing to show.
            return
        }
        view = root
        params = layout
        windows = manager
        shownSide = side
    }

    fun hide() {
        val shown = view ?: return
        try {
            windows?.removeView(shown)
        } catch (error: RuntimeException) {
            // Already gone.
        }
        view = null
        params = null
        windows = null
        shownSide = null
    }

    /** Overlay windows want a context made for them from Android 11 on. */
    fun overlayContext(context: Context): Context {
        val app = context.applicationContext
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return app
        val display = app.getSystemService(android.hardware.display.DisplayManager::class.java)
            .getDisplay(android.view.Display.DEFAULT_DISPLAY)
        return app.createWindowContext(display, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null)
    }

    private class Touch(
        private val context: Context,
        private val root: View,
        private val layout: WindowManager.LayoutParams,
        private val manager: WindowManager,
        private val left: Boolean,
        density: Float,
        private val screenHeight: Int,
    ) : View.OnTouchListener {
        private val main = Handler(Looper.getMainLooper())
        private val slop = ViewConfiguration.get(context).scaledTouchSlop
        private val pull = PULL_DP * density
        private var downX = 0f
        private var downY = 0f
        private var startY = 0
        private var moving = false
        private var travelled = false
        private var done = false
        private val startMoving = Runnable {
            moving = true
            root.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
        }

        @SuppressLint("ClickableViewAccessibility")
        override fun onTouch(v: View, event: MotionEvent): Boolean {
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    downY = event.rawY
                    startY = layout.y
                    moving = false
                    travelled = false
                    done = false
                    main.postDelayed(startMoving, LONG_PRESS_MS)
                    // The page starts loading while the finger is still down.
                    EdgePanel.prepare(context)
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    if (moving) {
                        layout.y = (startY + dy).toInt().coerceIn(0, screenHeight - root.height)
                        try {
                            manager.updateViewLayout(root, layout)
                        } catch (error: RuntimeException) {
                            // Hidden meanwhile.
                        }
                        return true
                    }
                    if (abs(dx) > slop || abs(dy) > slop) {
                        travelled = true
                        main.removeCallbacks(startMoving)
                    }
                    val inward = if (left) dx else -dx
                    if (!done && inward > pull) {
                        done = true
                        EdgePanel.open(context)
                    }
                }
                MotionEvent.ACTION_UP -> {
                    main.removeCallbacks(startMoving)
                    if (moving) {
                        EdgePanelPlugin.setHandleY(context, layout.y.toFloat() / screenHeight)
                    } else if (!done && !travelled) {
                        v.performClick()
                        EdgePanel.open(context)
                    }
                    moving = false
                }
                MotionEvent.ACTION_CANCEL -> {
                    main.removeCallbacks(startMoving)
                    moving = false
                }
            }
            return true
        }
    }
}
