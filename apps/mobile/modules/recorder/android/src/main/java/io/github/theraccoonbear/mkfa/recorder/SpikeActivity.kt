package io.github.theraccoonbear.mkfa.recorder

// Spike for #155: never to be merged. The whole screen of the test build.

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** A provider of its own class, so that it does not merge with those of the app. */
class SpikeFiles : FileProvider()

class SpikeActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var shown: TextView
  private lateinit var scroll: ScrollView
  private lateinit var start: Button
  private lateinit var stop: Button

  /** The walk that was picked; null follows the walk that runs, or else the last one. */
  private var chosen: String? = null

  private val refresh = object : Runnable {
    override fun run() {
      render()
      if (SpikeAlerts.running(applicationContext)) handler.postDelayed(this, 1000)
    }
  }

  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved)
    chosen = saved?.getString("walk")
    shown = TextView(this).apply {
      textSize = 13f
      setTextIsSelectable(true)
      setPadding(24, 16, 24, 16)
    }
    scroll = ScrollView(this).apply { addView(shown) }
    // The extras are for the emulator test, so that no walk of it calls a live service.
    start = button("Start walk") {
      begin(intent.getStringExtra("url"), intent.getIntExtra("every", 120))
    }
    stop = button("Stop walk") { confirmEnd() }
    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      fitsSystemWindows = true
      addView(button("Share log") { share() })
      addView(button("Copy log") { copy() })
      addView(button("Choose walk") { choose() })
      addView(start)
      addView(stop)
      addView(scroll)
    }
    setContentView(content)
    val wanted = mutableListOf(
      Manifest.permission.ACCESS_FINE_LOCATION,
      Manifest.permission.ACCESS_COARSE_LOCATION,
    )
    if (Build.VERSION.SDK_INT >= 33) wanted += Manifest.permission.POST_NOTIFICATIONS
    if (Build.VERSION.SDK_INT >= 23) requestPermissions(wanted.toTypedArray(), 1)
    // For the emulator test, which cannot tap before the permissions are asked for.
    if (saved == null && intent.getBooleanExtra("autostart", false)) {
      begin(intent.getStringExtra("url"), intent.getIntExtra("every", 120))
    }
  }

  override fun onSaveInstanceState(state: Bundle) {
    super.onSaveInstanceState(state)
    state.putString("walk", chosen)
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
    textSize = 20f
    minHeight = (64 * resources.displayMetrics.density).toInt()
    setOnClickListener { action() }
  }

  private fun walk(): File =
    chosen?.let { File(filesDir, it) } ?: SpikeAlerts.current(applicationContext)

  /** Changes the screen only when there is something new, and never under a selection. */
  private fun render() {
    val running = SpikeAlerts.running(applicationContext)
    start.isEnabled = !running
    stop.isEnabled = running
    if (shown.hasSelection()) return
    val state = if (running) "WALK RUNNING" else "not running"
    val text = "$state\n\n" +
      if (walk().exists()) SpikeAlerts.text(walk()) else "No walk yet."
    if (text == shown.text.toString()) return
    val at = scroll.scrollY
    shown.text = text
    scroll.post { scroll.scrollTo(0, at) }
  }

  /** After a change that the walker has asked for, which a selection must not hold back. */
  private fun show() {
    shown.text = ""
    handler.removeCallbacks(refresh)
    handler.post(refresh)
  }

  private fun choose() {
    val walks = SpikeAlerts.walks(applicationContext)
    if (walks.isEmpty()) return toast("No walk yet.")
    AlertDialog.Builder(this)
      .setTitle("Walks, newest first")
      .setItems(walks.map(SpikeAlerts::label).toTypedArray()) { _, i ->
        chosen = walks[i].name
        show()
        scroll.scrollTo(0, 0)
      }
      .show()
  }

  private fun copy() {
    if (!walk().exists()) return toast("No walk yet.")
    try {
      val clipboard = getSystemService(ClipboardManager::class.java)
      clipboard.setPrimaryClip(ClipData.newPlainText("spike log", SpikeAlerts.text(walk())))
      toast("Copied the log of ${SpikeAlerts.label(walk())}")
    } catch (e: RuntimeException) {
      // The system refuses a text of several hundred thousand characters.
      toast("Too long to copy. Use Share log.")
    }
  }

  private fun share() {
    if (!walk().exists()) return toast("No walk yet.")
    val directory = File(cacheDir, "share").apply { mkdirs() }
    val time = SimpleDateFormat("HHmmss", Locale.US).format(Date())
    val file = File(directory, "mkfa-spike-${walk().name.removeSuffix(".txt")}-shared-$time.txt")
    file.writeText(SpikeAlerts.text(walk()))
    val uri = FileProvider.getUriForFile(this, "$packageName.spike.share", file)
    val send = Intent(Intent.ACTION_SEND)
      .setType("text/plain")
      .putExtra(Intent.EXTRA_STREAM, uri)
      .putExtra(Intent.EXTRA_SUBJECT, file.name)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    send.clipData = ClipData.newRawUri(null, uri)
    startActivity(Intent.createChooser(send, "Share log"))
  }

  private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

  private fun begin(url: String?, every: Int) {
    val context = applicationContext
    if (SpikeAlerts.running(context)) return
    if (!hasPreciseLocation(context)) {
      return toast("Allow the precise location, then press Start walk.")
    }
    chosen = null
    SpikeAlerts.start(context, url, every.toLong())
    val store = RecordingStore.of(context)
    val now = System.currentTimeMillis()
    if (store.unfinished() == null) {
      store.start(now)
    } else if (statusOf(store.unfinished(), RecorderService.active) != Status.RECORDING) {
      store.continueRecording(Cause.RESUME, now)
    }
    RecorderService.start(context)
    show()
  }

  private fun confirmEnd() {
    AlertDialog.Builder(this)
      .setMessage("Stop this walk?")
      .setPositiveButton("Stop the walk") { _, _ -> end() }
      .setNegativeButton("Keep walking", null)
      .show()
  }

  private fun end() {
    val context = applicationContext
    if (!SpikeAlerts.running(context)) return
    RecorderService.stop(context)
    RecordingStore.of(context).finish(System.currentTimeMillis(), false)
    SpikeAlerts.stop(context)
    show()
  }
}
