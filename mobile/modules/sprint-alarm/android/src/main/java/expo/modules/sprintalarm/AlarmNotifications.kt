package expo.modules.sprintalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

internal object AlarmNotifications {
  const val RINGING_ID = 0x5A1A
  private const val RINGING_CHANNEL = "alarm_ringing"
  private const val FALLBACK_CHANNEL = "alarm_fallback"
  private const val MISSED_CHANNEL = "alarm_missed"

  fun allowed(context: Context): Boolean {
    createChannels(context)
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
    val channel = context.getSystemService(NotificationManager::class.java).getNotificationChannel(RINGING_CHANNEL)
    return channel.importance >= NotificationManager.IMPORTANCE_HIGH
  }

  private fun createChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java)
    // Silent: AlarmService makes the noise, on the alarm volume, until it is stopped.
    manager.createNotificationChannel(
      NotificationChannel(RINGING_CHANNEL, "Alarms and timers", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Shown while an alarm, timer or focus block is ringing"
        setSound(null, null)
        enableVibration(false)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      },
    )
    manager.createNotificationChannel(
      NotificationChannel(FALLBACK_CHANNEL, "Alarms without exact timing", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Used only while exact alarms are switched off for this app"
        // Alarm tones loop until the notification is touched, which is right here: this is the alarm.
        setSound(
          RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
          AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build(),
        )
      },
    )
    // Keeps the ordinary notification sound. An alarm tone would loop with no Stop button.
    manager.createNotificationChannel(
      NotificationChannel(MISSED_CHANNEL, "Missed alarms", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Alarms nobody answered, or that were due while the phone was off"
      },
    )
  }

  fun ringing(context: Context, item: AlarmItem): Notification {
    createChannels(context)
    val fullScreen = PendingIntent.getActivity(
      context,
      0,
      Intent(context, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    return NotificationCompat.Builder(context, RINGING_CHANNEL)
      .setSmallIcon(icon(context))
      .setContentTitle(item.title)
      .setContentText(item.body)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setOngoing(true)
      .setContentIntent(AlarmScheduler.openApp(context, item))
      .setFullScreenIntent(fullScreen, true)
      // Newer Android lets people swipe this away; that has to silence it too.
      .setDeleteIntent(action(context, AlarmReceiver.ACTION_STOP))
      .addAction(0, "Stop", action(context, AlarmReceiver.ACTION_STOP))
      .apply { if (item.snoozeMinutes > 0) addAction(0, "Snooze", action(context, AlarmReceiver.ACTION_SNOOZE)) }
      .build()
  }

  /** An ordinary notification, for an alarm that rang unanswered or couldn't ring. */
  fun showQuiet(context: Context, item: AlarmItem, missed: Boolean) {
    createChannels(context)
    if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return
    val notification = NotificationCompat.Builder(context, if (missed) MISSED_CHANNEL else FALLBACK_CHANNEL)
      .setSmallIcon(icon(context))
      .setContentTitle(if (missed) "Missed: ${item.title}" else item.title)
      .setContentText(item.body)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setContentIntent(AlarmScheduler.openApp(context, item))
      .setAutoCancel(true)
      .build()
    context.getSystemService(NotificationManager::class.java).notify(item.id, 1, notification)
  }

  private fun action(context: Context, name: String): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, AlarmReceiver::class.java).setAction(name).addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  /** The monochrome icon expo-notifications adds when one is configured, else the app's. */
  private fun icon(context: Context): Int =
    context.resources.getIdentifier("notification_icon", "drawable", context.packageName).takeIf { it != 0 }
      ?: android.R.drawable.ic_lock_idle_alarm
}
