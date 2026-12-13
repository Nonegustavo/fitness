package io.github.nonegustavo.fitness

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps the app running while a rest counts down as a live update (Android 16), so the seconds keep
 * going in the Super Island with the screen off or the app in the background: HyperOS freezes apps in
 * the background, and it never counts the time down by itself. It runs only during a rest, with the
 * workout's own notification; when it stops, the notification stays and carries on as before.
 */
class RestService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        running = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android wants the notification at once, even when the rest ended in the meantime.
        ServiceCompat.startForeground(
            this,
            WorkoutNotification.NOTIFICATION_ID,
            WorkoutNotification.current(this),
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
        )
        if (!WorkoutNotification.resting(this)) finish(remove = false)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        if (running === this) running = null
        super.onDestroy()
    }

    private fun finish(remove: Boolean) {
        // A new rest may have started since the stop was asked for.
        if (!remove && WorkoutNotification.resting(this)) return
        ServiceCompat.stopForeground(this, if (remove) ServiceCompat.STOP_FOREGROUND_REMOVE else ServiceCompat.STOP_FOREGROUND_DETACH)
        stopSelf()
    }

    companion object {
        @Volatile
        private var running: RestService? = null
        private val main = Handler(Looper.getMainLooper())

        fun start(context: Context) {
            if (running != null) return
            try {
                ContextCompat.startForegroundService(context, Intent(context, RestService::class.java))
            } catch (error: RuntimeException) {
                // Android 12+ refuses it from the background in some cases: the seconds then run while
                // the app is awake, and the rest's end still comes by the alarm.
            }
        }

        /** The rest is over: the notification stays (or goes, with remove, when the workout is gone). */
        fun stop(remove: Boolean) {
            main.post { running?.finish(remove) }
        }
    }
}
