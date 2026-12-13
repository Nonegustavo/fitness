package io.github.nonegustavo.fitness

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** The web app's switch for BackgroundService, and the phone settings that let it keep running (src/sync/background.ts). */
@CapacitorPlugin(name = "Background")
class BackgroundPlugin : Plugin() {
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
}
