package io.github.theraccoonbear.mkfa.compass

import android.content.Context
import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.sqrt

private const val READING = "reading"
/** Milliseconds from one reading to the next, at least. */
private const val PAUSE = 100L
private const val NANO_PER_MICRO = 1000.0

/**
 * What the compass of the phone says, for as long as somebody listens and the app is in front. The
 * meaning is worked out in packages/core/src/facing.ts (ADR-1165).
 */
class CompassModule : Module(), SensorEventListener {
  private var wanted = false
  private var inFront = true
  private var listening = false

  // Only used on the main thread, where the sensors report.
  private var status = SensorManager.SENSOR_STATUS_UNRELIABLE
  private var strength: Double? = null
  private var sentAt = 0L

  override fun definition() = ModuleDefinition {
    Name("MkfaCompass")
    Events(READING)

    /** The field of the earth there, by the model that Android brings. */
    Function("field") { lat: Double, lon: Double, time: Double ->
      val field = GeomagneticField(lat.toFloat(), lon.toFloat(), 0f, time.toLong())
      mapOf(
        "declination" to field.declination.toDouble(),
        "horizontal" to field.horizontalStrength / NANO_PER_MICRO,
        "total" to field.fieldStrength / NANO_PER_MICRO,
      )
    }

    OnStartObserving { follow { wanted = true } }
    OnStopObserving { follow { wanted = false } }
    // The system leaves sensors on when the screen goes off.
    OnActivityEntersForeground { follow { inFront = true } }
    OnActivityEntersBackground { follow { inFront = false } }
    OnDestroy { follow { wanted = false } }
  }

  /** Called from several threads. */
  @Synchronized
  private fun follow(change: () -> Unit) {
    change()
    val next = wanted && inFront
    if (next == listening) return
    val context = appContext.reactContext ?: return
    val manager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    if (next) {
      val rotation = manager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR) ?: return
      val magnetometer = manager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD) ?: return
      val main = Handler(Looper.getMainLooper())
      main.post { strength = null }
      manager.registerListener(this, magnetometer, SensorManager.SENSOR_DELAY_UI, main)
      manager.registerListener(this, rotation, SensorManager.SENSOR_DELAY_UI, main)
    } else {
      manager.unregisterListener(this)
    }
    listening = next
  }

  override fun onSensorChanged(event: SensorEvent) {
    val values = event.values
    if (event.sensor.type == Sensor.TYPE_MAGNETIC_FIELD) {
      // Android reports the rotation vector as accurate always, so the magnetometer is asked.
      status = event.accuracy
      strength = sqrt(values.take(3).sumOf { it.toDouble() * it })
      return
    }
    val now = SystemClock.elapsedRealtime()
    val strength = strength ?: return
    if (now - sentAt < PAUSE) return
    sentAt = now
    sendEvent(
      READING,
      mapOf(
        "time" to now.toDouble(),
        "x" to values[0].toDouble(),
        "y" to values[1].toDouble(),
        "z" to values[2].toDouble(),
        "w" to values[3].toDouble(),
        "accuracy" to (values.getOrNull(4) ?: -1f).toDouble(),
        "status" to status,
        "strength" to strength,
        "screen" to screen() * 90,
      ),
    )
  }

  override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit

  /** Quarter turns of the picture on the screen. */
  private fun screen(): Int {
    val activity = appContext.currentActivity ?: return 0
    @Suppress("DEPRECATION")
    val display =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) activity.display
      else activity.windowManager.defaultDisplay
    return display?.rotation ?: 0
  }
}
