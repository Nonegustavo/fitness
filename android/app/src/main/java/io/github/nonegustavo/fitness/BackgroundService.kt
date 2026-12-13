package io.github.nonegustavo.fitness

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps the app alive while it is in the background, so the web app's own sync keeps running with the
 * screen off: it sends what is still on the phone and brings what changed elsewhere, and Claude reads
 * fresh data without the app being opened. Without it, HyperOS freezes the app seconds after it leaves
 * the screen. It only keeps the process going (the web app decides what to do and how often, in
 * src/sync/background.ts); a quiet notification is the price Android asks for it. Started from
 * MainActivity.onResume, while the app is on screen (Android doesn't let it start from the background),
 * and turned off in Ajustes.
 */
class BackgroundService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        running = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(this), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        // Not sticky: a service brought back without the app's screen has no web app to keep running.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        super.onDestroy()
    }

    companion object {
        private const val NOTIFICATION_ID = 7301
        private const val CHANNEL = "segundo_plano"
        private const val PREFS = "background"
        private const val ENABLED = "enabled"

        @Volatile
        var running = false
            private set

        /** On unless turned off in Ajustes. */
        fun enabled(context: Context): Boolean =
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(ENABLED, true)

        fun setEnabled(context: Context, enabled: Boolean) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(ENABLED, enabled).apply()
            if (enabled) start(context) else context.stopService(Intent(context, BackgroundService::class.java))
        }

        fun start(context: Context) {
            if (running || !enabled(context)) return
            try {
                ContextCompat.startForegroundService(context, Intent(context, BackgroundService::class.java))
            } catch (error: RuntimeException) {
                // Refused (started too late, on the way to the background): the next return to the app tries again.
            }
        }

        private fun notification(context: Context): android.app.Notification {
            val manager = context.getSystemService(NotificationManager::class.java)
            if (manager.getNotificationChannel(CHANNEL) == null) {
                // The lowest importance: no sound, no icon in the status bar, folded at the bottom of the shade.
                val channel = NotificationChannel(CHANNEL, "Sincronização em segundo plano", NotificationManager.IMPORTANCE_MIN)
                channel.description = "Mantém os dados em dia com o app fechado. Pode silenciar."
                channel.setShowBadge(false)
                manager.createNotificationChannel(channel)
            }
            val open = PendingIntent.getActivity(
                context,
                0,
                context.packageManager.getLaunchIntentForPackage(context.packageName),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            return NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_fitness)
                .setContentTitle("Sincronizando em segundo plano")
                .setContentText("Os dados seguem em dia com o app fechado.")
                .setContentIntent(open)
                .setOngoing(true)
                .setSilent(true)
                .setShowWhen(false)
                .setPriority(NotificationCompat.PRIORITY_MIN)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .build()
        }
    }
}
