package io.github.theraccoonbear.mkfa.recorder

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.accessibility.AccessibilityManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.util.concurrent.Executors

/**
 * Takes a place that was shared from Google Maps, stores it, and then says so in a panel over that
 * app (ADR-1215). It needs none of the app's JavaScript, and makes no request. No error leaves it:
 * a recording may be running in this process.
 */
class ShareActivity : Activity() {
  private val main = Handler(Looper.getMainLooper())
  private val close = Runnable { finish() }
  private val accessibility by lazy { getSystemService(AccessibilityManager::class.java) }
  private val panel by lazy { makePanel() }
  private var staysOpen = true

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    if (state == null) {
      take(intent)
    } else {
      // Made again after Android has ended the app: the place is stored already. Not closed at
      // once, because another share can be what has brought it back, and comes right after this.
      main.post(close)
    }
  }

  /** Another place was shared while the panel of the last one is open. */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    take(intent)
  }

  private fun take(intent: Intent) {
    val text = runCatching {
      sharedText(
        intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString(),
        intent.getCharSequenceExtra(Intent.EXTRA_TITLE)?.toString(),
        intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
      )
    }.getOrDefault("")
    val url = mapsLink(text)
    if (url == null || text.length > MAX_TEXT) return show(getString(R.string.share_refused))
    val list = ShareTargets.listOf(runCatching { intent.getStringExtra(Intent.EXTRA_SHORTCUT_ID) }.getOrNull())
    val firstList = getString(R.string.share_first_list)
    change({ it.share(text, url, list, firstList, System.currentTimeMillis()) }) { stored(it, text, url) }
  }

  /** Changes the store on a thread of its own, one after the other, and goes on with what it gave. */
  private fun <T> change(block: (SavedPlaceStore) -> T, then: (T) -> Unit) {
    main.removeCallbacks(close)
    val context = applicationContext
    CHANGES.execute {
      // The error is dropped: it can name the place.
      val result = runCatching { block(SavedPlaceStore.of(context)) }
      main.post {
        if (!isDestroyed) result.fold(then) { show(getString(R.string.share_failed)) }
      }
      if (result.isSuccess) ShareTargets.publish(context, SavedPlaceStore.of(context))
    }
  }

  private fun stored(shared: SharedPlace, text: String, url: String) {
    val message = if (shared.isNew) R.string.share_stored else R.string.share_there
    val undo = getString(R.string.share_undo) to {
      change({ it.undo(shared) }) { show(getString(R.string.share_undone, shared.list.name)) }
    }
    val other = getString(R.string.share_other) to {
      change({ store -> store.listsByUse().filter { it.id != shared.list.id } }) { lists ->
        if (lists.isEmpty()) {
          show(getString(R.string.share_no_other))
        } else {
          val choices = lists.map { list ->
            list.name to {
              change({ it.move(shared, text, url, list.id, System.currentTimeMillis()) }) { stored(it, text, url) }
            }
          }
          show(getString(R.string.share_choose), choices, isQuestion = true)
        }
      }
    }
    show(getString(message, shared.list.name), if (shared.isNew) listOf(undo, other) else listOf(other))
  }

  /** A question stays until it is answered. */
  private fun show(message: String, choices: List<Pair<String, () -> Unit>> = emptyList(), isQuestion: Boolean = false) {
    // A screen reader says the title when the panel opens, and the text whenever it changes.
    title = message
    panel.removeAllViews()
    panel.addView(
      TextView(this).apply {
        text = message
        textSize = 16f
        setTextColor(NEAR_BLACK)
        setPadding(dp(8), dp(8), dp(8), dp(8))
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
      },
    )
    val buttons = LinearLayout(this).apply {
      orientation = if (isQuestion) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
    }
    (choices + (getString(R.string.share_close) to { finish() })).forEach { (label, act) ->
      buttons.addView(
        Button(this, null, android.R.attr.borderlessButtonStyle).apply {
          text = label
          isAllCaps = false
          textSize = 16f
          setTextColor(RASPBERRY)
          minHeight = dp(48)
          if (isQuestion) gravity = Gravity.START or Gravity.CENTER_VERTICAL
          setOnClickListener { act() }
        },
      )
    }
    panel.addView(buttons)
    staysOpen = isQuestion
    closeLater()
  }

  /** Not with a screen reader: how long that takes to get to the buttons cannot be known. */
  private fun closeLater() {
    main.removeCallbacks(close)
    if (staysOpen || accessibility.isTouchExplorationEnabled) return
    val time = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) SHOWN_MS else {
      accessibility.getRecommendedTimeoutMillis(
        SHOWN_MS, AccessibilityManager.FLAG_CONTENT_TEXT or AccessibilityManager.FLAG_CONTENT_CONTROLS,
      )
    }
    main.postDelayed(close, time.toLong())
  }

  override fun onUserInteraction() {
    super.onUserInteraction()
    closeLater()
  }

  override fun onStop() {
    super.onStop()
    finish()
  }

  override fun onDestroy() {
    main.removeCallbacks(close)
    super.onDestroy()
  }

  /** At the bottom, over the other app. A touch beside it closes it. */
  private fun makePanel(): LinearLayout {
    val column = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(12), dp(8), dp(12), dp(8))
    }
    val sheet = ScrollView(this).apply {
      background = GradientDrawable().apply {
        setColor(Color.WHITE)
        cornerRadius = dp(16).toFloat()
        setStroke(dp(1), LIGHT_CONTOUR)
      }
      elevation = dp(8).toFloat()
      // Or a touch between the buttons would go through to what closes it.
      isClickable = true
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      addView(column)
    }
    val around = FrameLayout(this).apply {
      fitsSystemWindows = true
      setOnClickListener { finish() }
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      addView(
        sheet,
        FrameLayout.LayoutParams(
          FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM,
        ).apply { setMargins(dp(12), dp(48), dp(12), dp(12)) },
      )
    }
    setContentView(around)
    return column
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

  private companion object {
    const val SHOWN_MS = 8_000
    const val MAX_TEXT = 100_000
    /** As in src/colours.ts. */
    const val NEAR_BLACK = 0xff212529.toInt()
    const val RASPBERRY = 0xffa61e4d.toInt()
    const val LIGHT_CONTOUR = 0xffd2ccc0.toInt()
    val CHANGES = Executors.newSingleThreadExecutor()
  }
}
