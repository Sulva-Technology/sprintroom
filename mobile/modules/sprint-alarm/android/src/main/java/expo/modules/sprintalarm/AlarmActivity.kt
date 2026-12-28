package expo.modules.sprintalarm

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextClock
import android.widget.TextView
import android.window.OnBackInvokedDispatcher

/**
 * The ringing alarm, over the lock screen. Plain Android views: it has to appear
 * at once, and work before React Native has started or the phone is unlocked.
 */
class AlarmActivity : Activity() {
  private lateinit var title: TextView
  private lateinit var body: TextView
  private lateinit var snooze: Button

  @Suppress("DEPRECATION")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {}
    }

    val clock = TextClock(this).apply {
      textSize = 72f
      typeface = Typeface.create("sans-serif-thin", Typeface.NORMAL)
      setTextColor(Color.WHITE)
      gravity = Gravity.CENTER
    }
    title = label(28f, Color.WHITE)
    body = label(17f, 0xFFCBD0D7.toInt())
    snooze = button(GLASS, Color.WHITE) { AlarmService.ringing?.snooze() }
    val stop = button(0xFFF6F7F8.toInt(), INK) { AlarmService.ringing?.stop() }.apply { text = "Stop" }

    setContentView(
      LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
        setPadding(dp(24), dp(72), dp(24), dp(56))
        background = aurora()
        addView(clock, wide())
        addView(title, wide().apply { topMargin = dp(24) })
        addView(body, wide().apply { topMargin = dp(8) })
        addView(View(context), LinearLayout.LayoutParams(1, 0, 1f))
        addView(snooze, wide(dp(64)))
        addView(stop, wide(dp(72)).apply { topMargin = dp(16) })
      },
    )
    showing = this
    refresh()
  }

  override fun onNewIntent(intent: Intent?) {
    super.onNewIntent(intent)
    refresh()
  }

  /** Show what is ringing now, or leave when nothing is. */
  internal fun refresh() {
    val item = AlarmService.ringing?.current ?: return finishAndRemoveTask()
    title.text = item.title
    body.text = item.body
    snooze.text = "Snooze ${item.snoozeMinutes} min"
    snooze.visibility = if (item.snoozeMinutes > 0) View.VISIBLE else View.GONE
  }

  /** Back must not hide a ringing alarm; Stop and Snooze are the ways out. Newer Androids ask the callback in onCreate. */
  @Deprecated("Deprecated in Java")
  override fun onBackPressed() = Unit

  override fun onDestroy() {
    if (showing === this) showing = null
    super.onDestroy()
  }

  private fun label(size: Float, color: Int) = TextView(this).apply {
    textSize = size
    setTextColor(color)
    gravity = Gravity.CENTER
    maxLines = 3
  }

  private fun button(color: Int, textColor: Int, onClick: () -> Unit) = Button(this).apply {
    textSize = 20f
    isAllCaps = false
    stateListAnimator = null
    setTextColor(textColor)
    background = GradientDrawable().apply {
      cornerRadius = dp(36).toFloat()
      setColor(color)
      setStroke(dp(1), GLASS_EDGE)
    }
    setOnClickListener { onClick() }
  }

  /** The app's own backdrop (src/lib/palette.ts, dark): soft pools of colour on near black. */
  private fun aurora(): Drawable {
    val metrics = resources.displayMetrics
    fun pool(rgb: Int, alpha: Int, x: Float, y: Float) = GradientDrawable().apply {
      gradientType = GradientDrawable.RADIAL_GRADIENT
      colors = intArrayOf((alpha shl 24) or rgb, rgb)
      setGradientCenter(x, y)
      gradientRadius = maxOf(metrics.widthPixels, metrics.heightPixels) * 0.5f
    }
    return LayerDrawable(
      arrayOf(
        ColorDrawable(0xFF08090D.toInt()),
        pool(0x16686E, 0x70, 0f, 0.04f),
        pool(0x9C3E5C, 0x52, 1f, 0.24f),
        pool(0x5442B2, 0x6B, 0f, 0.7f),
        pool(0x1E6E68, 0x4D, 1f, 0.98f),
      ),
    )
  }

  private fun wide(height: Int = LayoutParams.WRAP_CONTENT) = LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, height)

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

  companion object {
    private const val GLASS = 0x24FFFFFF
    private const val GLASS_EDGE = 0x33FFFFFF
    private const val INK = 0xFF14181C.toInt()

    @Volatile internal var showing: AlarmActivity? = null
      private set
  }
}
