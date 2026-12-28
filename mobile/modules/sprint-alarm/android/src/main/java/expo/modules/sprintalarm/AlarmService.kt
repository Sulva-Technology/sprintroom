package expo.modules.sprintalarm

import android.annotation.SuppressLint
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.util.Log
import org.json.JSONObject

/**
 * Rings: loops the phone's alarm sound at the alarm volume (which ignores silent
 * mode), vibrates, and shows the lock-screen alarm, until someone answers it.
 */
class AlarmService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private val giveUp = Runnable { unanswered() }
  private var player: MediaPlayer? = null
  private var focusRequest: AudioFocusRequest? = null
  internal var current: AlarmItem? = null
    private set

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val json = intent?.getStringExtra(AlarmReceiver.EXTRA_ITEM)
    val group = intent?.getStringExtra(AlarmReceiver.EXTRA_GROUP)
    if (json == null || group == null) {
      if (current == null) stopSelf()
      return START_NOT_STICKY
    }
    // A second alarm during the first takes over, and the first is noted as missed.
    current?.let { AlarmNotifications.showQuiet(this, it, missed = true) }
    ring(AlarmItem(group, JSONObject(json)))
    // If Android kills the app mid-ring, it starts again with the same alarm.
    return START_REDELIVER_INTENT
  }

  private fun ring(item: AlarmItem) {
    silence()
    current = item
    ringing = this
    val notification = AlarmNotifications.ringing(this, item)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startForeground(AlarmNotifications.RINGING_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED)
    } else {
      startForeground(AlarmNotifications.RINGING_ID, notification)
    }
    holdAwake(this)
    startSound(item.sound)
    if (item.vibrate) startVibration()
    handler.postDelayed(giveUp, RING_FOR_MS)
    changed()
  }

  fun stop() = finish()

  fun snooze() {
    current?.let { if (it.snoozeMinutes > 0) AlarmScheduler.snooze(this, it) }
    finish()
  }

  private fun unanswered() {
    current?.let { AlarmNotifications.showQuiet(this, it, missed = true) }
    finish()
  }

  private fun finish() {
    silence()
    current = null
    ringing = null
    @Suppress("DEPRECATION")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE) else stopForeground(true)
    stopSelf()
    releaseAwake()
    changed()
  }

  override fun onDestroy() {
    silence()
    if (ringing === this) ringing = null
    super.onDestroy()
  }

  private fun changed() {
    AlarmActivity.showing?.refresh()
    AlarmScheduler.onChange?.invoke()
  }

  private fun startSound(name: String) {
    val audio = getSystemService(AudioManager::class.java)
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ALARM)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(attributes).build()
        .also { audio.requestAudioFocus(it) }
    }
    // Someone on a call has the phone to their ear.
    val inCall = audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION
    val volume = if (inCall) 0.125f else 1f
    val sounds = listOfNotNull(
      bundled(name),
      RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_ALARM),
      RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
      // The phone's own sounds can be unreadable before the first unlock; this one never is.
      bundled("sprint_alarm"),
    )
    for (sound in sounds) {
      val candidate = MediaPlayer()
      try {
        candidate.setAudioAttributes(attributes)
        candidate.setDataSource(this, sound)
        candidate.isLooping = true
        candidate.setVolume(volume, volume)
        candidate.prepare()
        candidate.start()
        player = candidate
        return
      } catch (e: Exception) {
        Log.w("SprintAlarm", "Couldn't play $sound", e)
        candidate.release()
      }
    }
  }

  private fun bundled(name: String): Uri? {
    val id = if (name.isBlank()) 0 else resources.getIdentifier(name, "raw", packageName)
    return if (id == 0) null else Uri.parse("android.resource://$packageName/$id")
  }

  @Suppress("DEPRECATION")
  private fun startVibration() {
    val vibrator = getSystemService(Vibrator::class.java) ?: return
    val pattern = longArrayOf(0, 600, 400)
    when {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ->
        vibrator.vibrate(
          VibrationEffect.createWaveform(pattern, 0),
          VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM),
        )
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ->
        vibrator.vibrate(
          VibrationEffect.createWaveform(pattern, 0),
          AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build(),
        )
      else -> vibrator.vibrate(pattern, 0)
    }
  }

  private fun silence() {
    handler.removeCallbacks(giveUp)
    player?.runCatching { stop() }
    player?.release()
    player = null
    getSystemService(Vibrator::class.java)?.cancel()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      focusRequest?.let { getSystemService(AudioManager::class.java).abandonAudioFocusRequest(it) }
      focusRequest = null
    }
  }

  companion object {
    private const val RING_FOR_MS = 10 * 60_000L

    /** The service while something is ringing. Same process, main thread. */
    @SuppressLint("StaticFieldLeak")
    @Volatile
    internal var ringing: AlarmService? = null
      private set

    private var wakeLock: PowerManager.WakeLock? = null

    /** Keep the processor on from the moment the alarm fires until it is answered. */
    @Synchronized
    internal fun holdAwake(context: Context) {
      if (wakeLock?.isHeld == true) return
      wakeLock = context.applicationContext.getSystemService(PowerManager::class.java)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sprintroom:alarm")
        .apply { setReferenceCounted(false); acquire(RING_FOR_MS + 60_000L) }
    }

    @Synchronized
    internal fun releaseAwake() {
      wakeLock?.let { if (it.isHeld) it.release() }
      wakeLock = null
    }

    internal fun ringIntent(context: Context, group: String, json: String): Intent =
      Intent(context, AlarmService::class.java)
        .putExtra(AlarmReceiver.EXTRA_GROUP, group)
        .putExtra(AlarmReceiver.EXTRA_ITEM, json)
  }
}
