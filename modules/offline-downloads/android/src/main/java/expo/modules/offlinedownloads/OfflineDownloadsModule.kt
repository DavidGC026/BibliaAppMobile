package expo.modules.offlinedownloads

import android.content.Intent
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class OfflineDownloadsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OfflineDownloads")

    Function("start") {
      val context = requireNotNull(appContext.reactContext)
      ContextCompat.startForegroundService(context, Intent(context, OfflineDownloadService::class.java))
      Unit
    }

    Function("isRunning") {
      OfflineDownloadService.instance != null
    }

    Function("update") { label: String, phase: String, current: Int, total: Int ->
      OfflineDownloadService.instance?.updateNotification(label, phase, current, total)
      Unit
    }
  }
}
