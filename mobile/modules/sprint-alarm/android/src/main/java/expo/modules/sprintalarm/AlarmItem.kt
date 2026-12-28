package expo.modules.sprintalarm

import java.util.Calendar
import java.util.TimeZone
import org.json.JSONObject

/**
 * One alarm as JavaScript described it. When it rings is one of:
 *  - `at`      an instant (epoch ms), for timers and focus blocks
 *  - `local`   a wall-clock moment, "2026-12-25T07:00", which follows the phone's time zone
 *  - `weekly`  { hour, minute, days } with Sunday = 0
 */
internal class AlarmItem(val group: String, val json: JSONObject) {
  val id: String = json.getString("id")
  val title: String = json.optString("title")
  val body: String = json.optString("body")
  val url: String = json.optString("url")
  val vibrate: Boolean = json.optBoolean("vibrate", true)
  /** One of the app's own sounds. Blank: the phone's alarm sound. */
  val sound: String = json.optString("sound")
  val snoozeMinutes: Int = json.optInt("snoozeMinutes", 0)
  val repeats: Boolean = json.has("weekly")

  /** When a one-time alarm is due, whether or not that has passed. Null for repeating ones. */
  fun dueAt(zone: TimeZone = TimeZone.getDefault()): Long? {
    if (json.has("at")) return json.getLong("at")
    val parts = json.optString("local").split('-', 'T', ':').mapNotNull { it.toIntOrNull() }
    if (parts.size != 5) return null
    return Calendar.getInstance(zone).run {
      clear()
      set(parts[0], parts[1] - 1, parts[2], parts[3], parts[4])
      timeInMillis
    }
  }

  /** The first time this rings after `after`, or null if it never will. */
  fun nextTrigger(after: Long, zone: TimeZone = TimeZone.getDefault()): Long? {
    if (!repeats) return dueAt(zone)?.takeIf { it > after }
    val weekly = json.getJSONObject("weekly")
    val days = weekly.getJSONArray("days").let { d -> (0 until d.length()).map { d.getInt(it) } }
    return (0..7).firstNotNullOfOrNull { offset ->
      val day = Calendar.getInstance(zone).apply {
        timeInMillis = after
        add(Calendar.DAY_OF_YEAR, offset)
        set(Calendar.HOUR_OF_DAY, weekly.getInt("hour"))
        set(Calendar.MINUTE, weekly.getInt("minute"))
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
      }
      day.timeInMillis.takeIf { it > after && day.get(Calendar.DAY_OF_WEEK) - 1 in days }
    }
  }

  /** The same alarm, once more at `at`. Snoozing a snooze replaces it. */
  fun snoozedUntil(at: Long): AlarmItem {
    val copy = JSONObject(json.toString())
    copy.remove("weekly")
    copy.remove("local")
    copy.put("id", snoozeId(id))
    copy.put("at", at)
    return AlarmItem(SNOOZE_GROUP, copy)
  }

  companion object {
    const val SNOOZE_GROUP = "snooze"
    private const val SNOOZE_SUFFIX = "#snooze"

    fun baseId(id: String) = id.removeSuffix(SNOOZE_SUFFIX)

    fun snoozeId(id: String) = baseId(id) + SNOOZE_SUFFIX
  }
}
