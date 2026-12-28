package io.github.theraccoonbear.mkfa.recorder

import android.Manifest
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.database.sqlite.SQLiteException
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.HandlerThread
import android.os.SystemClock
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationCompat

private const val CHANNEL = "recording"
private const val RUNNING_NOTIFICATION = 1
private const val INTERRUPTED_NOTIFICATION = 2
private const val INTERVAL_MS = 1000L

enum class Problem { LOCATION_OFF, STORAGE }

/**
 * Commits every fix to the store while a segment is running. It lives exactly
 * as long as a running segment: a paused recording needs no service.
 */
class RecorderService : Service() {
  private val thread = HandlerThread("recorder")
  private val store by lazy { RecordingStore.of(this) }
  private val locations by lazy { getSystemService(Context.LOCATION_SERVICE) as LocationManager }
  private var listener: LocationListener? = null
  private var segment: Long? = null
  private var events: EventLog? = null

  override fun onBind(intent: Intent?) = null

  override fun onCreate() {
    super.onCreate()
    thread.start()
  }

  /** A null intent means that the system has restarted the service after its process died. */
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      ServiceCompat.startForeground(
        this,
        RUNNING_NOTIFICATION,
        notification(getString(R.string.recorder_recording), getString(R.string.recorder_recording_text)),
        ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION,
      )
      if (intent == null) {
        val unfinished = store.unfinished()
        // The recording that ran is in a damaged file, so it goes on as a new one.
        val isLost = unfinished == null && store.isRenewed
        if (!isLost && statusOf(unfinished, serviceActive = true) != Status.RECORDING) return giveUp()
        if (!hasPreciseLocation(this)) return interrupted()
        val now = System.currentTimeMillis()
        if (isLost) store.start(now) else store.continueRecording(Cause.RESTART, now)
      }
      listen(checkNotNull(store.unfinished()))
    } catch (e: RuntimeException) {
      // Not allowed to be in the foreground or to use the location, or no database.
      return interrupted()
    }
    active = true
    return START_STICKY
  }

  override fun onDestroy() {
    if (SpikeAlerts.running(this)) SpikeAlerts.note(this, "SERVICE destroyed")
    listener?.let(locations::removeUpdates)
    events?.end()
    thread.quitSafely()
    // When the segment is still running, nobody asked for this.
    val running = store.unfinished()?.segments?.last()?.takeIf { it.endedAt == null }?.id
    if (running != null && running == segment?.let(store::current)) {
      active = false
    }
    super.onDestroy()
  }

  private fun listen(recording: Recording) {
    listener?.let(locations::removeUpdates)
    events?.end()
    val id = recording.segments.last().id
    segment = id
    problem = null
    if (SpikeAlerts.running(this)) SpikeAlerts.note(this, "SERVICE listening for positions")
    val log = EventLog(this, recording).also { events = it }
    log.begin()
    listener = Listener(id, log).also {
      locations.requestLocationUpdates(LocationManager.GPS_PROVIDER, INTERVAL_MS, 0f, it, thread.looper)
    }
  }

  private fun giveUp(): Int {
    active = false
    stopSelf()
    return START_NOT_STICKY
  }

  private fun interrupted(): Int {
    notify(
      INTERRUPTED_NOTIFICATION,
      getString(R.string.recorder_interrupted),
      getString(R.string.recorder_interrupted_text),
    )
    return giveUp()
  }

  private inner class Listener(
    private val segment: Long,
    private val events: EventLog,
  ) : LocationListener {
    private val since = SystemClock.elapsedRealtimeNanos()

    /**
     * Synchronous on purpose: the system holds a wake lock until this returns,
     * so the device cannot fall asleep before the fix is stored.
     */
    override fun onLocationChanged(location: Location) {
      if (location.isBefore(since)) return
      try {
        val lost = store.add(segment, location.toFix())
        report(null)
        events.fix(location.time, stored = true, lost)
      } catch (e: SQLiteException) {
        report(Problem.STORAGE)
        events.fix(location.time, stored = false)
      }
      // Spike for #155: never to be merged.
      try {
        SpikeAlerts.onFix(this@RecorderService, location)
      } catch (e: Exception) {
        SpikeAlerts.note(this@RecorderService, "ERROR ${e.javaClass.simpleName}: ${e.message}")
      }
    }

    override fun onProviderDisabled(provider: String) {
      report(Problem.LOCATION_OFF)
      events.location(on = false)
    }

    override fun onProviderEnabled(provider: String) {
      report(null)
      events.location(on = true)
    }

    @Deprecated("Called by Android 9 and older")
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
  }

  private fun report(now: Problem?) {
    if (now == problem) return
    problem = now
    val text = when (now) {
      null -> R.string.recorder_recording_text
      Problem.LOCATION_OFF -> R.string.recorder_location_off
      Problem.STORAGE -> R.string.recorder_storage
    }
    notify(RUNNING_NOTIFICATION, getString(R.string.recorder_recording), getString(text))
  }

  private fun notify(id: Int, title: String, text: String) {
    try {
      NotificationManagerCompat.from(this)
        .notify(id, notification(title, text, running = id == RUNNING_NOTIFICATION))
    } catch (e: SecurityException) {
      // Notifications are not allowed; the app shows the same when it is opened.
    }
  }

  private fun notification(title: String, text: String, running: Boolean = true) =
    NotificationCompat.Builder(this, CHANNEL.also { createChannel() })
      .setSmallIcon(R.drawable.recorder_notification)
      .setContentTitle(title)
      .setContentText(text)
      .setOngoing(running)
      .setAutoCancel(!running)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setContentIntent(
        PendingIntent.getActivity(
          this,
          0,
          packageManager.getLaunchIntentForPackage(packageName),
          PendingIntent.FLAG_IMMUTABLE,
        ),
      )
      .build()

  private fun createChannel() = NotificationManagerCompat.from(this).createNotificationChannel(
    NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
      .setName(getString(R.string.recorder_channel))
      .build(),
  )

  companion object {
    /** True from the moment this process asks for the service until it asks it to end. */
    @Volatile var active = false
      private set

    @Volatile var problem: Problem? = null
      private set

    /** Records into the running segment of the store. The app has to be visible. */
    fun start(context: Context) {
      NotificationManagerCompat.from(context).cancel(INTERRUPTED_NOTIFICATION)
      active = true
      try {
        ContextCompat.startForegroundService(context, Intent(context, RecorderService::class.java))
      } catch (e: RuntimeException) {
        active = false
        throw e
      }
    }

    fun stop(context: Context) {
      active = false
      problem = null
      NotificationManagerCompat.from(context).cancel(INTERRUPTED_NOTIFICATION)
      context.stopService(Intent(context, RecorderService::class.java))
    }
  }
}

fun hasPreciseLocation(context: Context) = ContextCompat.checkSelfPermission(
  context,
  Manifest.permission.ACCESS_FINE_LOCATION,
) == PackageManager.PERMISSION_GRANTED

/**
 * Whether it was measured before [nanos] of the clock that counts from the boot. The time of a fix
 * is the satellites', which the clock of the device may differ from.
 */
internal fun Location.isBefore(nanos: Long) = elapsedRealtimeNanos < nanos

internal fun Location.toFix() = Fix(
  time = time,
  lat = latitude,
  lon = longitude,
  accuracy = if (hasAccuracy()) accuracy.toDouble() else null,
  altitude = if (hasAltitude()) altitude else null,
  altitudeAccuracy = if (LocationCompat.hasVerticalAccuracy(this)) {
    LocationCompat.getVerticalAccuracyMeters(this).toDouble()
  } else null,
  speed = if (hasSpeed()) speed.toDouble() else null,
  speedAccuracy = if (LocationCompat.hasSpeedAccuracy(this)) {
    LocationCompat.getSpeedAccuracyMetersPerSecond(this).toDouble()
  } else null,
)
