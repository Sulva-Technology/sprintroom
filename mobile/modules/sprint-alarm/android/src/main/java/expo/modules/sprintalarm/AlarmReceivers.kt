package expo.modules.sprintalarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.content.ContextCompat
import org.json.JSONObject

/** An alarm's moment has come, or Stop / Snooze was tapped on its notification. */
class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      ACTION_FIRE -> {
        val json = intent.getStringExtra(EXTRA_ITEM) ?: return
        val group = intent.getStringExtra(EXTRA_GROUP) ?: return
        val item = AlarmItem(group, JSONObject(json))
        AlarmScheduler.fired(context, item)
        AlarmService.holdAwake(context)
        try {
          ContextCompat.startForegroundService(context, AlarmService.ringIntent(context, group, json))
        } catch (e: IllegalStateException) {
          // Only without exact-alarm permission, when Android bars starting the ringer from here.
          Log.w("SprintAlarm", "Can't ring from the background; notifying instead", e)
          AlarmNotifications.showQuiet(context, item, missed = false)
          AlarmService.releaseAwake()
        }
      }
      ACTION_STOP -> AlarmService.ringing?.stop()
      ACTION_SNOOZE -> AlarmService.ringing?.snooze()
    }
  }

  companion object {
    const val ACTION_FIRE = "expo.modules.sprintalarm.FIRE"
    const val ACTION_STOP = "expo.modules.sprintalarm.STOP"
    const val ACTION_SNOOZE = "expo.modules.sprintalarm.SNOOZE"
    const val EXTRA_GROUP = "group"
    const val EXTRA_ITEM = "item"
  }
}

/** Puts every alarm back after a restart, app update, clock change or trip across time zones. */
class RescheduleReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    AlarmScheduler.rescheduleAll(context).forEach { AlarmNotifications.showQuiet(context, it, missed = true) }
  }
}
