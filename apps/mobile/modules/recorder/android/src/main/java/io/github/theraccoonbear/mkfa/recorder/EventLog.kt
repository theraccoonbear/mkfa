package io.github.theraccoonbear.mkfa.recorder

import android.app.ActivityManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.location.GnssStatus
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import androidx.core.content.ContextCompat
import kotlin.math.roundToInt

/**
 * Notes what can explain a gap while the last segment of [recording] runs (ADR-1159). It works
 * on a thread of its own, so that no fix waits for it, and no error leaves it. It never wakes
 * the device: its only timer stands still while the processor sleeps.
 */
internal class EventLog(
  private val context: Context,
  private val recording: Recording,
  private val recordings: RecordingStore = RecordingStore.of(context),
  private val store: EventStore = EventStore.of(context),
) {
  private val segment = recording.segments.last().id
  private val thread = HandlerThread("recorder-events", Process.THREAD_PRIORITY_BACKGROUND)
    .apply { start() }
  private val handler = Handler(thread.looper)

  // From here on only the thread uses what changes.
  private val watch = FixWatch(now())
  private var satellites: GnssStatus? = null
  private var satellitesAt = 0L
  private var power: Map<String, Any?>? = null
  private var locationOff = false

  private val check = Runnable {
    guard {
      watch.check(now())?.let { (kind, value) -> noteGap(kind, value) }
      waitForGap()
    }
  }

  private val gnss = object : GnssStatus.Callback() {
    override fun onStarted() = guard { note(EventKind.RECEIVER_STARTED) }

    override fun onStopped() = guard {
      satellites = null
      note(EventKind.RECEIVER_STOPPED)
    }

    override fun onSatelliteStatusChanged(status: GnssStatus) {
      satellites = status
      satellitesAt = SystemClock.elapsedRealtime()
    }
  }

  private val changes = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = guard(::notePower)
  }

  /** To be called before fixes are asked for, or the start of the receiver is missed. */
  fun begin() {
    guard { locations().registerGnssStatusCallback(gnss, handler) }
    guard {
      val filter = IntentFilter().apply {
        addAction(Intent.ACTION_SCREEN_ON)
        addAction(Intent.ACTION_SCREEN_OFF)
        addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED)
        addAction(PowerManager.ACTION_DEVICE_IDLE_MODE_CHANGED)
        if (Build.VERSION.SDK_INT >= 33) addAction(PowerManager.ACTION_DEVICE_LIGHT_IDLE_MODE_CHANGED)
      }
      ContextCompat.registerReceiver(
        context, changes, filter, null, handler, ContextCompat.RECEIVER_NOT_EXPORTED,
      )
    }
    post {
      store.prune(recordings::ids)
      // Without an end, the segment before was cut off.
      recording.segments.dropLast(1).lastOrNull()?.takeIf { it.endedAt == null }
        ?.let { note(EventKind.PROCESS_ENDED, exitAfter(it.startedAt)) }
      notePower()
      waitForGap()
    }
  }

  fun fix(time: Long, stored: Boolean, lost: Int = 0) {
    val at = now()
    post {
      watch.fix(at, time, stored, lost).forEach { (kind, value) ->
        if (kind == EventKind.FIXES_BACK || kind == EventKind.NO_FIX) noteGap(kind, value)
        else note(kind, value)
      }
      waitForGap()
    }
  }

  fun location(on: Boolean) = post {
    if (on != locationOff) return@post
    locationOff = !on
    note(if (on) EventKind.LOCATION_ON else EventKind.LOCATION_OFF)
  }

  fun end() {
    guard { locations().unregisterGnssStatusCallback(gnss) }
    guard { context.unregisterReceiver(changes) }
    handler.removeCallbacks(check)
    // What is waiting is still written.
    thread.quitSafely()
  }

  private fun locations() = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager

  private fun waitForGap() {
    handler.removeCallbacks(check)
    watch.remaining(now())?.let { handler.postDelayed(check, it) }
  }

  private fun note(kind: EventKind, value: Map<String, Any?> = emptyMap()) {
    // After damage to the recordings, this one goes on under other ids.
    val (recording, segment) = recordings.current(recording.id, segment)
    store.add(Event(recording, segment, System.currentTimeMillis(), kind, value))
  }

  private fun noteGap(kind: EventKind, value: Map<String, Any?>) = note(
    kind,
    value + mapOf(
      "satellites" to satellites?.let {
        summaryOf(it) + ("age" to SystemClock.elapsedRealtime() - satellitesAt)
      },
      "power" to powerNow(),
    ),
  )

  private fun notePower() {
    val now = powerNow()
    if (now == power) return
    power = now
    note(EventKind.POWER, now)
  }

  private fun powerNow(): Map<String, Any?> {
    val manager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    return mapOf(
      "powerSave" to manager.isPowerSaveMode,
      "locationMode" to
        if (Build.VERSION.SDK_INT >= 28) locationMode(manager.locationPowerSaveMode) else null,
      "doze" to manager.isDeviceIdleMode,
      "lightDoze" to if (Build.VERSION.SDK_INT >= 33) manager.isDeviceLightIdleMode else null,
      "screenOn" to manager.isInteractive,
    )
  }

  /**
   * Why the process ended that was alive at [time]: the first one to end after it. Later ones
   * recorded nothing. The system keeps only some of the reasons.
   */
  private fun exitAfter(time: Long): Map<String, Any?> {
    val exit = if (Build.VERSION.SDK_INT < 30) null else {
      (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager)
        .getHistoricalProcessExitReasons(context.packageName, 0, 0)
        .filter { it.timestamp >= time }
        .minByOrNull { it.timestamp }
        ?.let { mapOf("reason" to exitReason(it.reason), "status" to it.status, "endedAt" to it.timestamp) }
    }
    return exit ?: mapOf("reason" to "notKnown")
  }

  private fun post(block: () -> Unit) {
    handler.post { guard(block) }
  }

  /** An error here would end the process, and the recording with it. */
  private fun guard(block: () -> Unit) {
    try {
      block()
    } catch (e: Exception) {
      // Then this event is missing.
    }
  }
}

private fun now() = Moment(SystemClock.elapsedRealtime(), SystemClock.uptimeMillis())

/** Numbers only: which satellites they are, and where in the sky, would narrow down the place. */
internal fun summaryOf(status: GnssStatus): Map<String, Any?> {
  val all = 0 until status.satelliteCount
  // Zero: known to be there, but not received.
  val signals = all.map(status::getCn0DbHz).filter { it > 0 }
  return mapOf(
    "visible" to status.satelliteCount,
    "used" to all.count(status::usedInFix),
    "meanSignal" to signals.takeIf { it.isNotEmpty() }?.average()?.let(::tenths),
    "bestSignal" to signals.maxOrNull()?.toDouble()?.let(::tenths),
  )
}

private fun tenths(value: Double) = (value * 10).roundToInt() / 10.0
