package expo.modules.sprintalarm

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.os.Build
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Real alarms on a real Android system: `./gradlew :sprint-alarm:connectedDebugAndroidTest`. */
@RunWith(AndroidJUnit4::class)
class AlarmRingTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val context = instrumentation.targetContext
  private val device = UiDevice.getInstance(instrumentation)

  @get:Rule
  val notifications: GrantPermissionRule =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) GrantPermissionRule.grant(Manifest.permission.POST_NOTIFICATIONS)
    else GrantPermissionRule.grant()

  @Before fun clean() {
    assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
    AlarmScheduler.sync(context, "test", emptyList())
    AlarmScheduler.cancelSnooze(context, "a")
    context.getSystemService(NotificationManager::class.java).cancelAll()
    waitFor("quiet before starting", 5_000) { !alarmSoundPlaying() }
  }

  @After fun quiet() {
    device.executeShellCommand("dumpsys deviceidle unforce")
    device.executeShellCommand("dumpsys battery reset")
    instrumentation.runOnMainSync { AlarmService.ringing?.stop() }
    AlarmScheduler.cancelSnooze(context, "a")
    device.wakeUp()
  }

  private fun item(id: String, title: String, inMs: Long) = AlarmItem(
    "test",
    JSONObject().put("id", id).put("title", title).put("body", "Body").put("snoozeMinutes", 9).put("at", System.currentTimeMillis() + inMs),
  )

  private fun waitFor(what: String, timeoutMs: Long = 30_000, check: () -> Boolean) {
    val end = System.currentTimeMillis() + timeoutMs
    while (System.currentTimeMillis() < end) {
      if (check()) return
      Thread.sleep(100)
    }
    throw AssertionError("Timed out waiting for: $what")
  }

  private fun alarmSoundPlaying() = context.getSystemService(AudioManager::class.java).activePlaybackConfigurations
    .any { it.audioAttributes.usage == AudioAttributes.USAGE_ALARM }

  @Test fun wakesASleepingPhoneAndRingsUntilStopped() {
    // Screen off and in Doze, as at 6 am on a bedside table. Unplugging wakes the screen, so it comes first.
    device.executeShellCommand("dumpsys battery unplug")
    Thread.sleep(2_000)
    device.sleep()
    waitFor("the screen to go off") { !device.isScreenOn }
    // Emulators ship with Doze off.
    device.executeShellCommand("dumpsys deviceidle enable deep")
    val doze = device.executeShellCommand("dumpsys deviceidle force-idle")
    assertEquals(doze, "IDLE", device.executeShellCommand("dumpsys deviceidle get deep").trim())
    val alarm = item("a", "Wake up", 8_000)
    AlarmScheduler.sync(context, "test", listOf(alarm))
    assertEquals(alarm.dueAt(), context.getSystemService(AlarmManager::class.java).nextAlarmClock?.triggerTime)
    Thread.sleep(3_000)
    assertFalse("the screen must still be off", device.isScreenOn)

    waitFor("the alarm to ring") { AlarmService.ringing?.current?.id == "a" }
    val late = System.currentTimeMillis() - alarm.dueAt()!!
    assertTrue("rang $late ms late", late in 0..3_000)
    waitFor("the alarm sound") { alarmSoundPlaying() }
    waitFor("the screen to light up") { device.isScreenOn }
    waitFor("the full-screen alarm") { AlarmActivity.showing != null }
    assertNotNull("Stop on the alarm screen", device.wait(Until.findObject(By.text("Stop")), 10_000))
    assertNotNull("title on the alarm screen", device.findObject(By.text("Wake up")))

    // Back doesn't hide it.
    device.pressBack()
    Thread.sleep(1_000)
    assertNotNull("back closed the alarm screen", AlarmActivity.showing)
    assertNotNull("back hid the alarm", device.findObject(By.text("Stop")))

    device.wait(Until.findObject(By.text("Stop")), 10_000).click()
    waitFor("silence") { AlarmService.ringing == null && !alarmSoundPlaying() }
    assertTrue("a one-time alarm is forgotten once it has rung", AlarmScheduler.items(context).none { it.id == "a" })
  }

  @Test fun snoozeRingsAgainLater() {
    device.sleep()
    AlarmScheduler.sync(context, "test", listOf(item("a", "Snooze me", 4_000)))
    waitFor("the alarm to ring") { AlarmService.ringing != null }
    device.wait(Until.findObject(By.textStartsWith("Snooze 9")), 10_000).click()
    waitFor("silence") { AlarmService.ringing == null }
    val snoozed = AlarmScheduler.items(context).single { it.group == AlarmItem.SNOOZE_GROUP }
    val minutes = (snoozed.dueAt()!! - System.currentTimeMillis()) / 60_000.0
    assertTrue("snoozed for $minutes min", minutes in 8.8..9.0)
    assertEquals(snoozed.dueAt(), context.getSystemService(AlarmManager::class.java).nextAlarmClock?.triggerTime)

    AlarmScheduler.cancelSnooze(context, "a")
    assertTrue(AlarmScheduler.items(context).isEmpty())
  }

  /** While the phone is in use Android shows a banner instead of the full page. */
  @Test fun stopOnTheBannerSilencesIt() {
    AlarmScheduler.sync(context, "test", listOf(item("a", "Banner", 3_000)))
    waitFor("the alarm to ring") { AlarmService.ringing != null }
    val manager = context.getSystemService(NotificationManager::class.java)
    waitFor("the notification") { manager.activeNotifications.any { it.id == AlarmNotifications.RINGING_ID } }
    val banner = manager.activeNotifications.first { it.id == AlarmNotifications.RINGING_ID }.notification
    assertEquals(listOf("Stop", "Snooze"), banner.actions.map { it.title.toString() })
    banner.actions[0].actionIntent.send()
    waitFor("silence") { AlarmService.ringing == null && !alarmSoundPlaying() }
  }

  @Test fun secondAlarmTakesOverFromTheFirst() {
    AlarmScheduler.sync(context, "test", listOf(item("a", "First", 3_000), item("b", "Second", 6_000)))
    waitFor("the first") { AlarmService.ringing?.current?.id == "a" }
    waitFor("the second") { AlarmService.ringing?.current?.id == "b" }
    val manager = context.getSystemService(NotificationManager::class.java)
    waitFor("the note that the first was missed") { manager.activeNotifications.any { it.tag == "a" } }

    // Stop means silence: the note about the first must not sound like an alarm.
    Thread.sleep(2_000)
    instrumentation.runOnMainSync { AlarmService.ringing?.stop() }
    waitFor("silence", 5_000) { !alarmSoundPlaying() }
    Thread.sleep(2_000)
    assertFalse("still silent", alarmSoundPlaying())
  }

  @Test fun damagedListDoesNotStopNewAlarms() {
    context.createDeviceProtectedStorageContext().getSharedPreferences("sprint_alarm", Context.MODE_PRIVATE)
      .edit().putString("items", "[{oops").commit()
    assertTrue(AlarmScheduler.rescheduleAll(context).isEmpty())
    AlarmScheduler.sync(context, "test", listOf(item("a", "New", 60_000)))
    assertEquals(listOf("a"), AlarmScheduler.items(context).map { it.id })
  }

  @Test fun switchingAnAlarmOffMeansSilence() {
    AlarmScheduler.sync(context, "test", listOf(item("a", "Off", 4_000)))
    AlarmScheduler.sync(context, "test", emptyList())
    Thread.sleep(7_000)
    assertNull(AlarmService.ringing)
  }

  @Test fun updatingTheListDoesNotSilenceARingingAlarm() {
    AlarmScheduler.sync(context, "test", listOf(item("a", "Still here", 2_000)))
    waitFor("the alarm to ring") { AlarmService.ringing != null }
    AlarmScheduler.sync(context, "test", emptyList())
    Thread.sleep(500)
    assertNotNull(AlarmService.ringing)
  }
}
