package io.github.theraccoonbear.mkfa.recorder

// Spike for #155: never to be merged. The whole screen of the test build.

import android.Manifest
import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class SpikeActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var shown: TextView

  private val refresh = object : Runnable {
    override fun run() {
      val context = applicationContext
      val state = if (SpikeAlerts.running(context)) "WALK RUNNING" else "not running"
      shown.text = listOf(
        "$state\n",
        SpikeAlerts.summary(context),
        "\nLog, newest first:",
        SpikeAlerts.lines(context).asReversed().joinToString("\n\n"),
      ).joinToString("\n")
      handler.postDelayed(this, 1000)
    }
  }

  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved)
    shown = TextView(this).apply {
      textSize = 13f
      setTextIsSelectable(true)
      setPadding(24, 16, 24, 16)
    }
    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      fitsSystemWindows = true
      setPadding(32, 32, 32, 32)
      addView(button("Start walk") { begin(null, 120) })
      addView(button("Stop walk") { end() })
      addView(button("Load now") { SpikeAlerts.load(applicationContext, "button") })
      addView(ScrollView(context).apply { addView(shown) })
    }
    setContentView(content)
    val wanted = mutableListOf(
      Manifest.permission.ACCESS_FINE_LOCATION,
      Manifest.permission.ACCESS_COARSE_LOCATION,
    )
    if (Build.VERSION.SDK_INT >= 33) wanted += Manifest.permission.POST_NOTIFICATIONS
    if (Build.VERSION.SDK_INT >= 23) requestPermissions(wanted.toTypedArray(), 1)
    // For the emulator test, which cannot tap.
    if (saved == null && intent.getBooleanExtra("autostart", false)) begin(intent.getStringExtra("url"), intent.getIntExtra("every", 120))
  }

  override fun onResume() {
    super.onResume()
    handler.post(refresh)
  }

  override fun onPause() {
    handler.removeCallbacks(refresh)
    super.onPause()
  }

  private fun button(label: String, action: () -> Unit) = Button(this).apply {
    text = label
    setOnClickListener { action() }
  }

  private fun begin(url: String?, every: Int) {
    val context = applicationContext
    if (!hasPreciseLocation(context)) {
      SpikeAlerts.note(context, "Not started: allow the precise location, then press Start walk.")
      return
    }
    SpikeAlerts.start(context, url, every.toLong())
    val store = RecordingStore.of(context)
    val now = System.currentTimeMillis()
    if (store.unfinished() == null) {
      store.start(now)
    } else if (statusOf(store.unfinished(), RecorderService.active) != Status.RECORDING) {
      store.continueRecording(Cause.RESUME, now)
    }
    RecorderService.start(context)
  }

  private fun end() {
    val context = applicationContext
    if (!SpikeAlerts.running(context)) return
    RecorderService.stop(context)
    RecordingStore.of(context).finish(System.currentTimeMillis(), false)
    SpikeAlerts.stop(context)
  }
}
