package expo.modules.sprintalarm

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray

class SprintAlarmModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val main = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("SprintAlarm")
    Events("onChange")

    OnCreate { AlarmScheduler.onChange = { sendEvent("onChange") } }
    OnDestroy { AlarmScheduler.onChange = null }

    AsyncFunction("sync") { group: String, items: String ->
      val array = JSONArray(items)
      AlarmScheduler.sync(context, group, (0 until array.length()).map { AlarmItem(group, array.getJSONObject(it)) })
    }

    /** Silence `id` if it is ringing, and forget its snooze. */
    AsyncFunction("dismiss") { id: String ->
      AlarmScheduler.cancelSnooze(context, id)
      main.post {
        val service = AlarmService.ringing
        if (service != null && AlarmItem.baseId(service.current?.id.orEmpty()) == id) service.stop()
      }
      sendEvent("onChange")
    }

    Function("ringing") {
      AlarmService.ringing?.current?.let { mapOf("id" to AlarmItem.baseId(it.id), "title" to it.title) }
    }

    AsyncFunction("snoozed") {
      AlarmScheduler.items(context)
        .filter { it.group == AlarmItem.SNOOZE_GROUP }
        .map { mapOf("id" to AlarmItem.baseId(it.id), "title" to it.title, "at" to it.dueAt()?.toDouble()) }
    }

    Function("access") {
      mapOf(
        "engine" to "clock",
        "authorized" to true,
        "exact" to AlarmScheduler.canBeExact(context),
        "notifications" to AlarmNotifications.allowed(context),
        "fullScreen" to (
          Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
            context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
          ),
        "audible" to (context.getSystemService(AudioManager::class.java).getStreamVolume(AudioManager.STREAM_ALARM) > 0),
      )
    }

    AsyncFunction("requestAccess") { true }

    Function("openSettings") { kind: String ->
      val app = Uri.fromParts("package", context.packageName, null)
      val intent = when {
        kind == "exact" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ->
          Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app)
        kind == "fullScreen" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE ->
          Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app)
        kind == "notifications" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ->
          Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        kind == "audible" -> Intent(Settings.ACTION_SOUND_SETTINGS)
        else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
      }
      context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }
}
