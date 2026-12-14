package io.github.nonegustavo.fitness

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.WebView
import com.getcapacitor.Bridge
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.WebViewListener
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * The web app's side of the side handle (src/panel/native.ts): its switch, Android's permission to draw over
 * other apps, and the side. It also follows the app's screen: the handle is over it too, and goes away with it
 * (the panel's page is served by this app's bridge).
 */
@CapacitorPlugin(name = "EdgePanel")
class EdgePanelPlugin : Plugin() {
    override fun load() {
        current = this
        // The app's page starts again when it was updated: the panel's kept page would still be the old one.
        bridge.addWebViewListener(object : WebViewListener() {
            override fun onPageStarted(webView: WebView) = EdgePanel.forget()
        })
    }

    /** Called to the screen (a notification, its icon), the app shows and not the panel over it. */
    override fun handleOnStart() {
        EdgePanel.close(context)
        EdgeHandle.refresh(context)
    }

    override fun handleOnDestroy() {
        if (current === this) current = null
        EdgePanel.destroy(context)
        EdgeHandle.refresh(context)
    }

    @PluginMethod
    fun status(call: PluginCall) = call.resolve(status())

    @PluginMethod
    fun setEnabled(call: PluginCall) {
        prefs(context).edit().putBoolean(ENABLED, call.getBoolean("enabled", true) ?: true).apply()
        bridge.executeOnMainThread {
            EdgeHandle.refresh(context)
            call.resolve(status())
        }
    }

    @PluginMethod
    fun setSide(call: PluginCall) {
        val side = if (call.getString("side") == "left") "left" else "right"
        prefs(context).edit().putString(SIDE, side).apply()
        bridge.executeOnMainThread {
            EdgeHandle.refresh(context, rebuild = true)
            call.resolve(status())
        }
    }

    /** The handle's height, thickness and distance from the edge, in dp. */
    @PluginMethod
    fun setHandle(call: PluginCall) {
        val size = HandleSize(
            height = (call.getInt("height") ?: DEFAULT_SIZE.height).coerceIn(16, 160),
            width = (call.getInt("width") ?: DEFAULT_SIZE.width).coerceIn(2, 24),
            gap = (call.getInt("gap") ?: DEFAULT_SIZE.gap).coerceIn(0, 24),
        )
        prefs(context).edit()
            .putInt(HANDLE_HEIGHT, size.height)
            .putInt(HANDLE_WIDTH, size.width)
            .putInt(HANDLE_GAP, size.gap)
            .apply()
        bridge.executeOnMainThread {
            EdgeHandle.refresh(context, rebuild = true)
            call.resolve(status())
        }
    }

    @PluginMethod
    fun setTheme(call: PluginCall) {
        val theme = when (call.getString("theme")) {
            "light" -> "light"
            "system" -> "system"
            else -> "dark"
        }
        prefs(context).edit().putString(THEME, theme).apply()
        bridge.executeOnMainThread {
            // The kept panel was made with the old colors.
            EdgePanel.forget()
            call.resolve(status())
        }
    }

    /** Android's screen for "Exibir sobre outros apps"; the app's settings where a phone has no such screen. */
    @PluginMethod
    fun askPermission(call: PluginCall) {
        val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
        if (!open(intent)) open(appSettings())
        call.resolve()
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        open(appSettings())
        call.resolve()
    }

    /** Ajustes' "Ver o painel": the panel over the app itself. */
    @PluginMethod
    fun open(call: PluginCall) {
        bridge.executeOnMainThread {
            EdgePanel.open(context)
            call.resolve()
        }
    }

    private fun appSettings() = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))

    private fun open(intent: Intent): Boolean = try {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        true
    } catch (error: RuntimeException) {
        false
    }

    private fun status(): JSObject {
        val maker = Build.MANUFACTURER.lowercase()
        return JSObject()
            .put("enabled", enabled(context))
            .put("permission", Settings.canDrawOverlays(context))
            .put("side", side(context))
            .put("theme", theme(context))
            .put(
                "handle",
                handleSize(context).let { JSObject().put("height", it.height).put("width", it.width).put("gap", it.gap) },
            )
            .put("pullOnly", true)
            .put("xiaomi", maker.contains("xiaomi") || maker.contains("redmi") || maker.contains("poco"))
    }

    companion object {
        private const val PREFS = "edge_panel"
        private const val ENABLED = "enabled"
        private const val SIDE = "side"
        private const val HANDLE_Y = "handle_y"
        private const val THEME = "theme"
        private const val HANDLE_HEIGHT = "handle_height"
        private const val HANDLE_WIDTH = "handle_width"
        private const val HANDLE_GAP = "handle_gap"

        /** Short and thick, against the edge. */
        val DEFAULT_SIZE = HandleSize(height = 40, width = 8, gap = 0)

        /** The plugin of the app's screen, while it exists. On the main thread. */
        var current: EdgePanelPlugin? = null
            private set

        /** The bridge that serves the panel's page, while the app's screen exists. */
        val bridge: Bridge?
            get() = current?.getBridge()

        private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

        /** Off until turned on in Ajustes. */
        fun enabled(context: Context): Boolean = prefs(context).getBoolean(ENABLED, false)

        fun side(context: Context): String = prefs(context).getString(SIDE, "right") ?: "right"

        /** The panel's colors: "dark" (the default), "light" or "system" (as the phone). */
        fun theme(context: Context): String = prefs(context).getString(THEME, "dark") ?: "dark"

        fun handleSize(context: Context): HandleSize {
            val stored = prefs(context)
            return HandleSize(
                height = stored.getInt(HANDLE_HEIGHT, DEFAULT_SIZE.height),
                width = stored.getInt(HANDLE_WIDTH, DEFAULT_SIZE.width),
                gap = stored.getInt(HANDLE_GAP, DEFAULT_SIZE.gap),
            )
        }

        /** Where the handle is, as a share of the screen's height from the top. */
        fun handleY(context: Context): Float = prefs(context).getFloat(HANDLE_Y, 0.35f)

        fun setHandleY(context: Context, share: Float) {
            prefs(context).edit().putFloat(HANDLE_Y, share.coerceIn(0.05f, 0.9f)).apply()
        }
    }
}

/** The handle's bar, in dp: its height, its thickness and its distance from the screen's edge. */
data class HandleSize(val height: Int, val width: Int, val gap: Int)
