package expo.modules.sprintalarm

import java.util.Calendar
import java.util.TimeZone
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AlarmItemTest {
  private val lagos = TimeZone.getTimeZone("Africa/Lagos")
  private val newYork = TimeZone.getTimeZone("America/New_York")

  private fun item(json: String) = AlarmItem("alarms", JSONObject(json))

  private fun time(zone: TimeZone, y: Int, m: Int, d: Int, h: Int, min: Int) =
    Calendar.getInstance(zone).run { clear(); set(y, m - 1, d, h, min); timeInMillis }

  @Test fun `one-time alarm rings at its wall-clock time wherever the phone is`() {
    val alarm = item("""{"id":"a","local":"2026-12-25T07:00"}""")
    val now = time(lagos, 2026, 12, 24, 22, 0)
    assertEquals(time(lagos, 2026, 12, 25, 7, 0), alarm.nextTrigger(now, lagos))
    assertEquals(time(newYork, 2026, 12, 25, 7, 0), alarm.nextTrigger(now, newYork))
  }

  @Test fun `one-time alarm never rings twice`() {
    val alarm = item("""{"id":"a","at":1000}""")
    assertEquals(1000L, alarm.nextTrigger(999))
    assertNull(alarm.nextTrigger(1000))
  }

  @Test fun `weekday alarm skips the weekend`() {
    val alarm = item("""{"id":"a","weekly":{"hour":7,"minute":30,"days":[1,2,3,4,5]}}""")
    // Friday 25 Dec 2026, just rung.
    val now = time(lagos, 2026, 12, 25, 7, 30)
    assertEquals(time(lagos, 2026, 12, 28, 7, 30), alarm.nextTrigger(now, lagos))
  }

  @Test fun `once-a-week alarm comes round seven days later`() {
    val alarm = item("""{"id":"a","weekly":{"hour":7,"minute":30,"days":[5]}}""")
    val now = time(lagos, 2026, 12, 25, 7, 30)
    assertEquals(time(lagos, 2027, 1, 1, 7, 30), alarm.nextTrigger(now, lagos))
  }

  @Test fun `daily alarm keeps its wall-clock time across a clock change`() {
    val alarm = item("""{"id":"a","weekly":{"hour":7,"minute":0,"days":[0,1,2,3,4,5,6]}}""")
    val now = time(newYork, 2027, 3, 13, 7, 0)
    assertEquals(time(newYork, 2027, 3, 14, 7, 0), alarm.nextTrigger(now, newYork))
  }

  @Test fun `an alarm's own sound is kept when it is snoozed, and is optional`() {
    assertEquals("focus_done", item("""{"id":"a","sound":"focus_done","at":1}""").snoozedUntil(5000).sound)
    assertEquals("", item("""{"id":"a","at":1}""").sound)
  }

  @Test fun `snoozing a snooze keeps one entry and still belongs to the same alarm`() {
    val alarm = item("""{"id":"a","title":"Up","snoozeMinutes":9,"weekly":{"hour":7,"minute":0,"days":[1]}}""")
    val again = alarm.snoozedUntil(5000).snoozedUntil(9000)
    assertEquals(AlarmItem.snoozeId("a"), again.id)
    assertEquals("a", AlarmItem.baseId(again.id))
    assertEquals(9000L, again.nextTrigger(0))
    assertEquals(false, again.repeats)
  }
}
