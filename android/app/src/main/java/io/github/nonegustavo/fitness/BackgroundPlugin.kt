package io.github.nonegustavo.fitness

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.webkit.JavascriptInterface
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * The web app's side of BackgroundService (src/sync/background.ts): its switch, the phone settings that let
 * it keep running, and the page it wakes.
 */
@CapacitorPlugin(name = "Background")
class BackgroundPlugin : Plugin() {
    /** Whether the app is on the screen. Read by the page too, on a thread of the WebView's. */
    @Volatile
    var onScreen = true
        private set

    private var working = false

    override fun load() {
        page = this
        bridge.webView.addJavascriptInterface(Screen(), "fitnessScreen")
    }

    override fun handleOnStart() {
        onScreen = true
    }

    override fun handleOnStop() {
        onScreen = false
    }

    override fun handleOnDestroy() {
        if (page === this) page = null
    }

    /** window.fitnessScreen: awake in the background, the page reads as visible, and asks here for the truth. */
    inner class Screen {
        @JavascriptInterface
        fun isOn(): Boolean = onScreen
    }

    /** Whether the service has work for the page. On the main thread. */
    fun setAwake(awake: Boolean) {
        working = awake
        updateAwake()
    }

    /**
     * Awake, the page counts as visible with the app off the screen, the only state in which the WebView
     * doesn't suspend it: while it works for the service, and while the side panel is in use over another app.
     * Otherwise it goes back to what the window is, also when the user came back meanwhile. On the main thread.
     */
    fun updateAwake() {
        val view = bridge.webView
        view.dispatchWindowVisibilityChanged(if (working || EdgePanel.inUse) View.VISIBLE else view.windowVisibility)
    }

    /** The page finished the work it was woken for. */
    @PluginMethod
    fun rest(call: PluginCall) {
        bridge.executeOnMainThread { BackgroundService.rest() }
        call.resolve()
    }

    @PluginMethod
    fun status(call: PluginCall) = call.resolve(status())

    @PluginMethod
    fun setEnabled(call: PluginCall) {
        BackgroundService.setEnabled(context, call.getBoolean("enabled", true) ?: true)
        call.resolve(status())
    }

    /** Android's own question: "let the app run in the background without restrictions?". */
    @SuppressLint("BatteryLife")
    @PluginMethod
    fun askBatteryExemption(call: PluginCall) {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
        if (!open(intent)) open(appSettings())
        call.resolve()
    }

    /** The app's page in the phone's settings: on a Xiaomi, Início automático and Economia de bateria are there. */
    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        open(appSettings())
        call.resolve()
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
        val power = context.getSystemService(PowerManager::class.java)
        val maker = Build.MANUFACTURER.lowercase()
        return JSObject()
            .put("enabled", BackgroundService.enabled(context))
            .put("running", BackgroundService.running)
            .put("batteryUnrestricted", power.isIgnoringBatteryOptimizations(context.packageName))
            .put("xiaomi", maker.contains("xiaomi") || maker.contains("redmi") || maker.contains("poco"))
    }

    companion object {
        /** The app's page, while its screen exists. On the main thread. */
        var page: BackgroundPlugin? = null
            private set
    }
}
