package io.github.nonegustavo.fitness

import android.annotation.SuppressLint
import android.content.Context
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
import android.view.animation.OvershootInterpolator
import android.widget.FrameLayout
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.max

/**
 * The tab on the edge of the screen, over any app, this one included (Android's "Exibir sobre outros apps").
 * A pull toward the middle opens the panel (EdgePanel), with the bar coming out a little behind the finger; a
 * tap does nothing. A long press and then up or down moves it, and it stays there. It is only a still view in
 * a small window, so it costs nothing while untouched.
 *
 * Shown while it's turned on in Ajustes, the permission is granted, and the app's page exists (it serves the
 * panel). It stays where it is while the panel is open, which covers it. All on the main thread.
 */
object EdgeHandle {
    /** Room for the finger around the bar, on the inner side and above and below it. */
    private const val TOUCH_EXTRA_DP = 14
    private const val TOUCH_MIN_WIDTH_DP = 24

    /** How far the finger pulls until the panel opens, and how far from its place the bar gets at most. */
    private const val PULL_DP = 40
    private const val OUT_DP = 26

    /** The bar is see-through in its place and gets solid as it's pulled (the share of COLOR's own opacity). */
    private const val COLOR = 0xF0787880.toInt()
    private const val STILL_ALPHA = 181

    private const val BACK_MS = 260L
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
            EdgePanelPlugin.bridge != null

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
                setColor(COLOR)
                alpha = STILL_ALPHA
            }
        }
        val root = FrameLayout(windowContext).apply {
            contentDescription = "Abrir o painel do NoneFit"
            // Only from a screen reader, which can't pull: a finger's tap never gets here (see Touch).
            setOnClickListener { EdgePanel.open(context) }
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
        root.setOnTouchListener(Touch(context, root, bar, layout, manager, side == "left", density, screenHeight))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // Keeps the system's back gesture from taking the pull on that strip of the edge (Android allows a
            // small share of the edge).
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

    /**
     * The finger on the handle. Nothing here answers a tap: the bar is easy to touch by accident, over the edge
     * of whatever is being used. The window takes no more of the screen than the bar needs, so it's made wider
     * only while the bar is out of its place.
     */
    private class Touch(
        private val context: Context,
        private val root: View,
        private val bar: View,
        private val layout: WindowManager.LayoutParams,
        private val manager: WindowManager,
        private val left: Boolean,
        density: Float,
        private val screenHeight: Int,
    ) : View.OnTouchListener {
        private val main = Handler(Looper.getMainLooper())
        private val slop = ViewConfiguration.get(context).scaledTouchSlop
        private val pull = PULL_DP * density
        private val out = OUT_DP * density
        private val stillWidth = layout.width
        private var downX = 0f
        private var downY = 0f
        private var startY = 0

        /** Being moved up and down, after a long press. */
        private var moving = false

        /** Coming out behind the finger. */
        private var pulling = false

        /** This pull has opened the panel already. */
        private var opened = false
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
                    pulling = false
                    opened = false
                    main.postDelayed(startMoving, LONG_PRESS_MS)
                    // The page starts loading while the finger is still down.
                    EdgePanel.prepare(context)
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    if (moving) {
                        layout.y = (startY + dy).toInt().coerceIn(0, screenHeight - root.height)
                        update()
                        return true
                    }
                    if (abs(dx) > slop || abs(dy) > slop) main.removeCallbacks(startMoving)
                    if (opened) return true
                    val inward = if (left) dx else -dx
                    // A finger going up or down isn't pulling, until it turns to the middle.
                    if (!pulling) {
                        if (inward <= slop / 2f || inward < abs(dy)) return true
                        pulling = true
                        bar.animate().cancel()
                    }
                    comeOut(inward)
                    if (inward >= pull) {
                        opened = true
                        root.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK)
                        EdgePanel.open(context)
                        // Back to its place while the panel covers it.
                        goBack()
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    main.removeCallbacks(startMoving)
                    if (moving) EdgePanelPlugin.setHandleY(context, layout.y.toFloat() / screenHeight)
                    if (pulling && !opened) goBack()
                    if (!opened) EdgePanel.rest()
                    moving = false
                    pulling = false
                }
            }
            return true
        }

        /** The bar behind the finger: close at first, then holding back more and more. */
        private fun comeOut(inward: Float) {
            if (layout.width == stillWidth) {
                layout.width = stillWidth + out.toInt()
                update()
            }
            val distance = out * (1 - exp(-max(inward, 0f) / out))
            bar.translationX = if (left) distance else -distance
            bar.background.alpha = STILL_ALPHA + ((255 - STILL_ALPHA) * (inward / pull).coerceIn(0f, 1f)).toInt()
        }

        /** Springs back to the edge, and the window with it. */
        private fun goBack() {
            bar.animate()
                .translationX(0f)
                .setDuration(BACK_MS)
                .setInterpolator(OvershootInterpolator(1.4f))
                .withEndAction {
                    bar.background.alpha = STILL_ALPHA
                    layout.width = stillWidth
                    update()
                }
        }

        private fun update() {
            try {
                manager.updateViewLayout(root, layout)
            } catch (error: RuntimeException) {
                // Hidden meanwhile.
            }
        }
    }
}
