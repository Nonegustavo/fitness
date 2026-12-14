package io.github.nonegustavo.fitness

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Keeps the web app's own sync going with the app off the screen: it sends what is still on the phone and
 * brings what changed elsewhere, and Claude reads fresh data without the app being opened. It takes two
 * things:
 *
 * - The app alive. Without a foreground service, HyperOS freezes it seconds after it leaves the screen. A
 *   quiet notification is the price Android asks for it.
 * - The page awake. The WebView suspends a hidden page after one minute, timers and database included,
 *   however alive the app is. So every few minutes the page counts as visible for as long as its work
 *   takes (BackgroundPlugin.setAwake), and the phone doesn't sleep meanwhile. The page knows that nobody
 *   is looking (src/lib/screen.ts), does its work and says when it's done (src/sync/background.ts).
 *
 * Started from MainActivity.onResume, while the app is on screen (Android doesn't let it start from the
 * background), and turned off in Ajustes.
 */
class BackgroundService : Service() {
    private val main = Handler(Looper.getMainLooper())
    private val alarms by lazy { getSystemService(AlarmManager::class.java) }
    private val cpu by lazy {
        getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NoneFit:sincronizacao")
            .apply { setReferenceCounted(false) }
    }
    private val onAlarm = AlarmManager.OnAlarmListener { wakePage() }
    private val onTooLong = Runnable { restPage() }
    private val letPhoneSleep = Runnable { if (cpu.isHeld) cpu.release() }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        current = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(this), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        scheduleWake()
        // Not sticky: a service brought back without the app's screen has no web app to keep running.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        if (current === this) current = null
        alarms.cancel(onAlarm)
        main.removeCallbacks(onTooLong)
        main.removeCallbacks(letPhoneSleep)
        BackgroundPlugin.page?.setAwake(false)
        letPhoneSleep.run()
        super.onDestroy()
    }

    /** An alarm and not a timer: timers stop while the phone sleeps with the screen off. */
    private fun scheduleWake() {
        val at = SystemClock.elapsedRealtime() + WAKE_EVERY_MS
        alarms.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, "NoneFit:sincronizacao", onAlarm, main)
    }

    private fun wakePage() {
        scheduleWake()
        val page = BackgroundPlugin.page
        if (page == null) {
            // The app's screen was closed and its page went with it: nothing left to keep running.
            stopSelf()
            return
        }
        // On screen the page is awake anyway, and keeps its own rhythm.
        if (page.onScreen) return
        main.removeCallbacks(letPhoneSleep)
        cpu.acquire(WAKE_LIMIT_MS + AFTER_WAKE_MS)
        page.setAwake(true)
        main.postDelayed(onTooLong, WAKE_LIMIT_MS)
    }

    /**
     * The page finished its work, or took too long. The WebView still gives it a minute before suspending
     * it again, and the phone stays up for the first seconds of it, for the last things it sends.
     */
    private fun restPage() {
        main.removeCallbacks(onTooLong)
        BackgroundPlugin.page?.setAwake(false)
        main.postDelayed(letPhoneSleep, AFTER_WAKE_MS)
    }

    companion object {
        private const val NOTIFICATION_ID = 7301
        private const val CHANNEL = "segundo_plano"
        private const val PREFS = "background"
        private const val ENABLED = "enabled"

        /** Often enough for Claude, easy on the battery. */
        private const val WAKE_EVERY_MS = 5 * 60_000L

        /** A page that never says it's done isn't kept awake longer than this. */
        private const val WAKE_LIMIT_MS = 2 * 60_000L
        private const val AFTER_WAKE_MS = 10_000L

        @Volatile
        private var current: BackgroundService? = null

        val running: Boolean
            get() = current != null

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

        /** The page says that the work it was woken for is done. On the main thread. */
        fun rest() {
            current?.restPage()
        }

        /** Wakes the page now, as the next alarm would (the side panel closed after changing data). On the main thread. */
        fun wakeNow() {
            current?.wakePage()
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
