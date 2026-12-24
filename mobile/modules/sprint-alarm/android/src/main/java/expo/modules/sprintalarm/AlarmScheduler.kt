package expo.modules.sprintalarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * Keeps the list of alarms on disk and hands each one to Android's alarm clock.
 * The list lives in device-protected storage, readable after a restart even
 * before the phone is first unlocked.
 */
internal object AlarmScheduler {
  private const val TAG = "SprintAlarm"
  private const val KEY = "items"

  /** Told whenever something starts ringing, stops or snoozes. */
  @Volatile var onChange: (() -> Unit)? = null

  private fun prefs(context: Context) =
    context.createDeviceProtectedStorageContext().getSharedPreferences("sprint_alarm", Context.MODE_PRIVATE)

  @Synchronized
  fun items(context: Context): List<AlarmItem> {
    return try {
      val array = JSONArray(prefs(context).getString(KEY, "[]"))
      (0 until array.length()).map { i ->
        array.getJSONObject(i).let { AlarmItem(it.getString("group"), it.getJSONObject("item")) }
      }
    } catch (e: JSONException) {
      // Crashing here would repeat at every restart and block new alarms. Opening the app sets them all again.
      Log.e(TAG, "The saved alarms are unreadable", e)
      emptyList()
    }
  }

  private fun save(context: Context, items: List<AlarmItem>) {
    val array = JSONArray()
    items.forEach { array.put(JSONObject().put("group", it.group).put("item", it.json)) }
    // commit, not apply: the process may be killed the moment a receiver returns.
    prefs(context).edit().putString(KEY, array.toString()).commit()
  }

  /** Make `group` exactly `wanted`, leaving other groups alone. */
  @Synchronized
  fun sync(context: Context, group: String, wanted: List<AlarmItem>) {
    val now = System.currentTimeMillis()
    val all = items(context)
    val keep = wanted.mapTo(HashSet()) { it.id }
    for (old in all) {
      if (old.group != group || old.id in keep) continue
      // Already due: it is ringing or about to. Only an explicit dismiss silences it.
      val due = old.dueAt()
      if (due != null && due <= now) continue
      cancelTrigger(context, old)
    }
    val live = wanted.filter { it.nextTrigger(now) != null }
    save(context, all.filter { it.group != group } + live)
    live.forEach { schedule(context, it) }
  }

  @Synchronized
  fun snooze(context: Context, item: AlarmItem) {
    val again = item.snoozedUntil(System.currentTimeMillis() + item.snoozeMinutes * 60_000L)
    save(context, items(context).filter { it.id != again.id } + again)
    schedule(context, again)
  }

  /** Forget a snooze of `id`. The alarm itself stays. */
  @Synchronized
  fun cancelSnooze(context: Context, id: String) {
    val (gone, rest) = items(context).partition { it.id == AlarmItem.snoozeId(id) }
    if (gone.isEmpty()) return
    gone.forEach { cancelTrigger(context, it) }
    save(context, rest)
  }

  /** `item` has gone off: line up its next ring, or drop it if that was the only one. */
  @Synchronized
  fun fired(context: Context, item: AlarmItem) {
    if (item.repeats) schedule(context, item) else save(context, items(context).filter { it.id != item.id })
  }

  /**
   * After a restart, update, clock or time zone change Android has forgotten the
   * alarms, or has them at the wrong moment. Returns the ones whose time passed
   * while the phone couldn't ring.
   */
  @Synchronized
  fun rescheduleAll(context: Context): List<AlarmItem> {
    val now = System.currentTimeMillis()
    val (live, missed) = items(context).partition { it.nextTrigger(now) != null }
    save(context, live)
    live.forEach { schedule(context, it) }
    return missed
  }

  private fun schedule(context: Context, item: AlarmItem) {
    val at = item.nextTrigger(System.currentTimeMillis()) ?: return
    val manager = context.getSystemService(AlarmManager::class.java)
    val fire = trigger(context, item)
    try {
      // The only kind Android never delays: it exits Doze and shows the alarm icon.
      manager.setAlarmClock(AlarmManager.AlarmClockInfo(at, openApp(context, item)), fire)
    } catch (e: SecurityException) {
      Log.w(TAG, "Exact alarms are switched off; this one may be late", e)
      manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, fire)
    }
  }

  private fun cancelTrigger(context: Context, item: AlarmItem) {
    context.getSystemService(AlarmManager::class.java).cancel(trigger(context, item))
  }

  private fun trigger(context: Context, item: AlarmItem): PendingIntent {
    val intent = Intent(context, AlarmReceiver::class.java)
      .setAction(AlarmReceiver.ACTION_FIRE)
      .setData(Uri.fromParts("sprint-alarm", item.id, null))
      .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
      .putExtra(AlarmReceiver.EXTRA_GROUP, item.group)
      .putExtra(AlarmReceiver.EXTRA_ITEM, item.json.toString())
    return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  /** Opens SprintRoom at the screen this alarm is about. */
  fun openApp(context: Context, item: AlarmItem): PendingIntent {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent()
    if (item.url.isNotEmpty()) intent.setAction(Intent.ACTION_VIEW).setData(Uri.parse(item.url))
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  fun canBeExact(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
      context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()
}
