package com.openptt.app.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.openptt.app.Conn
import com.openptt.app.MainActivity
import com.openptt.app.Ptt
import com.openptt.app.R
import com.openptt.app.data.ContactRequest
import com.openptt.app.data.Prefs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch

/**
 * Keeps the relay connection open while the app is in the background, so beeps and
 * direct talk arrive with the screen off. Shows a small persistent notification (Android requires it).
 */
class PttService : Service() {
    companion object {
        private const val CH_STATUS = "status"
        private const val CH_BEEP = "beeps"
        private const val ID_STATUS = 1
        private const val CH_REQ = "requests"
        private const val ID_BEEP = 2

        fun start(ctx: Context) = ContextCompat.startForegroundService(ctx, Intent(ctx, PttService::class.java))
        fun stop(ctx: Context) = ctx.stopService(Intent(ctx, PttService::class.java))
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_STATUS, "Connection", NotificationManager.IMPORTANCE_MIN))
        nm.createNotificationChannel(NotificationChannel(CH_BEEP, "Beeps & messages", NotificationManager.IMPORTANCE_HIGH))
        nm.createNotificationChannel(NotificationChannel(CH_REQ, "Contact requests", NotificationManager.IMPORTANCE_HIGH))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val micGranted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val type = if (Build.VERSION.SDK_INT >= 30) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK or (if (micGranted) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0)
        } else 0
        ServiceCompat.startForeground(this, ID_STATUS, status("Connecting…"), type)
        Ptt.connect()

        scope.coroutineContext[kotlinx.coroutines.Job]?.children?.forEach { it.cancel() }
        scope.launch {
            Ptt.conn.collect { c ->
                getSystemService(NotificationManager::class.java).notify(ID_STATUS, status(when (c) {
                    Conn.Online -> "Online. Ready for push-to-talk"
                    Conn.Connecting -> "Connecting…"
                    Conn.Offline -> "Offline. Reconnecting…"
                }))
            }
        }
        scope.launch {
            combine(Ptt.beeps, Ptt.chats) { b, c -> b to c.values.sumOf { l -> l.count { !it.read } } }.collect { (beeps, unheard) ->
                val nm = getSystemService(NotificationManager::class.java)
                when {
                    beeps.isNotEmpty() -> nm.notify(ID_BEEP, alert("${Ptt.nameOf(beeps.last())} is beeping you", "Tap to talk, send to voicemail, or ignore"))
                    unheard > 0 -> nm.notify(ID_BEEP, alert("$unheard new message${if (unheard > 1) "s" else ""}", "Tap to open"))
                    else -> nm.cancel(ID_BEEP)
                }
            }
        }
        scope.launch {
            // Pop up once per new contact request (remembered across restarts); clear pop-ups for
            // requests handled elsewhere, and forget them so a later re-request pops up again.
            var known = Prefs.notifiedRequests.mapNotNull { it.toIntOrNull() }.toSet()
            var previous = emptySet<Int>()
            Ptt.requests.collect { reqs ->
                val nm = getSystemService(NotificationManager::class.java)
                val ids = reqs.map { it.id }.toSet()
                for (r in reqs) if (r.id !in known) nm.notify(RequestActionReceiver.notificationId(r.id), requestAlert(r))
                val handled = previous - ids
                for (id in handled) nm.cancel(RequestActionReceiver.notificationId(id))
                known = known + ids - handled
                previous = ids
                Prefs.notifiedRequests = known.map { it.toString() }.toSet()
            }
        }
        return START_STICKY
    }

    private fun requestAction(r: ContactRequest, action: String, code: Int) = PendingIntent.getBroadcast(this, code,
        Intent(this, RequestActionReceiver::class.java).setAction(action)
            .putExtra(RequestActionReceiver.EXTRA_ID, r.id).putExtra(RequestActionReceiver.EXTRA_HANDLE, r.handle),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun requestAlert(r: ContactRequest): Notification = NotificationCompat.Builder(this, CH_REQ)
        .setSmallIcon(R.drawable.ic_stat_ptt)
        .setContentTitle("${r.displayName} wants to add you")
        .setContentText("@${r.handle}. Add them back to talk, beep and message each other.")
        .setCategory(NotificationCompat.CATEGORY_SOCIAL).setPriority(NotificationCompat.PRIORITY_HIGH)
        .setAutoCancel(true).setContentIntent(openApp())
        .addAction(0, "Ignore", requestAction(r, RequestActionReceiver.ACTION_IGNORE, r.id * 2))
        .addAction(0, "Add back", requestAction(r, RequestActionReceiver.ACTION_ACCEPT, r.id * 2 + 1))
        .build()

    override fun onDestroy() {
        scope.cancel()
        Ptt.disconnect()
        super.onDestroy()
    }

    private fun openApp() = PendingIntent.getActivity(this, 0,
        Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun status(text: String): Notification = NotificationCompat.Builder(this, CH_STATUS)
        .setSmallIcon(R.drawable.ic_stat_ptt).setContentTitle("OpenPTT").setContentText(text)
        .setOngoing(true).setContentIntent(openApp()).setPriority(NotificationCompat.PRIORITY_MIN).build()

    private fun alert(title: String, text: String): Notification = NotificationCompat.Builder(this, CH_BEEP)
        .setSmallIcon(R.drawable.ic_stat_ptt).setContentTitle(title).setContentText(text)
        .setCategory(NotificationCompat.CATEGORY_CALL).setPriority(NotificationCompat.PRIORITY_HIGH)
        .setAutoCancel(true).setContentIntent(openApp()).setFullScreenIntent(openApp(), true).build()
}
