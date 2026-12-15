package expo.modules.offlinedownloads

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

class OfflineDownloadService : HeadlessJsTaskService() {
  private var downloadWakeLock: PowerManager.WakeLock? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Descargas offline", NotificationManager.IMPORTANCE_LOW)
      )
    }
    ServiceCompat.startForeground(
      this, NOTIFICATION_ID, notification("Preparando descargas", "", 0, 0),
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
    )
    // El bloqueo es de CPU: la pantalla puede apagarse. No compartimos el
    // bloqueo de Headless JS, que también usa el widget y puede liberar.
    downloadWakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "$packageName:OfflineDownloads")
      .apply { setReferenceCounted(false); acquire(MAX_DURATION_MS) }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    super.onStartCommand(intent, flags, startId)
    // Si muere el proceso, la cola se recupera al abrir la app, con su sesión.
    return START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?) = HeadlessJsTaskConfig(
    TASK_NAME, Arguments.createMap(), MAX_DURATION_MS, true
  )

  fun updateNotification(label: String, phase: String, current: Int, total: Int) {
    getSystemService(NotificationManager::class.java)
      .notify(NOTIFICATION_ID, notification(label, phase, current, total))
  }

  private fun notification(label: String, phase: String, current: Int, total: Int): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val contentIntent = launchIntent?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle(label)
      .setContentText(if (total > 0) "$phase · $current de $total" else "Descargando contenido para leer sin conexión")
      .setContentIntent(contentIntent)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOnlyAlertOnce(true)
      .setOngoing(true)
      .setProgress(total.coerceAtLeast(0), current.coerceIn(0, total.coerceAtLeast(0)), total <= 0)
      .build()
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    // Android 15 limita dataSync a seis horas diarias en segundo plano.
    // Detener inmediatamente evita un cierre por incumplir ese límite.
    instance = null
    stopSelf()
  }

  override fun onDestroy() {
    instance = null
    downloadWakeLock?.let { if (it.isHeld) it.release() }
    downloadWakeLock = null
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }

  companion object {
    const val TASK_NAME = "BibliaOfflineDownloads"
    private const val CHANNEL_ID = "offline-downloads"
    private const val NOTIFICATION_ID = 24019
    private const val MAX_DURATION_MS = 6 * 60 * 60 * 1000L
    @Volatile var instance: OfflineDownloadService? = null
      private set
  }
}
