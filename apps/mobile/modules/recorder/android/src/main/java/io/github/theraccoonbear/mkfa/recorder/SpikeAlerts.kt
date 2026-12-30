package io.github.theraccoonbear.mkfa.recorder

// Spike for #155: never to be merged. Boundaries of a synthetic grid around the start are held in
// memory and compared with each position inside the recorder service; a crossing makes a sound. The
// log holds times and device states, never a coordinate. Each walk has a log file of its own, and
// nothing deletes or overwrites one.

import android.content.Context
import android.location.Location
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.concurrent.thread
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

/** The description of a layer of a parcel service: the real host, and no position. */
const val SPIKE_URL =
  "https://services3.arcgis.com/n6uYoouQZW75n5WI/arcgis/rest/services/" +
    "Wisconsin_Statewide_Parcels_DB/FeatureServer/0?f=json"

/** The one log of the first build, which is still shown. */
private const val EARLIER = "spike-log.txt"
private const val SIDE = 50.0
private const val CELLS = 30
private const val MAX_ACCURACY = 25f
private const val GAP_MS = 5_000L
private const val LOAD_EVERY_S = 120L
private const val RATE = 44_100
private const val CHANNEL = "spike_alerts"
private const val LAT_METRES = 111_132.0
private const val LON_METRES = 111_320.0

/** A square of the grid: longitude and latitude by turns, three pieces to a side, closed. */
private class Cell(val ring: DoubleArray) {
  fun holds(lon: Double, lat: Double): Boolean {
    var inside = false
    for (i in 0 until ring.size - 2 step 2) {
      val x1 = ring[i]
      val y1 = ring[i + 1]
      val x2 = ring[i + 2]
      val y2 = ring[i + 3]
      if ((y1 > lat) != (y2 > lat) && lon < x1 + (lat - y1) / (y2 - y1) * (x2 - x1)) inside = !inside
    }
    return inside
  }

  fun metresFrom(lon: Double, lat: Double): Double {
    val width = LON_METRES * cos(lat * PI / 180)
    var least = Double.MAX_VALUE
    for (i in 0 until ring.size - 2 step 2) {
      val ax = (ring[i] - lon) * width
      val ay = (ring[i + 1] - lat) * LAT_METRES
      val dx = (ring[i + 2] - ring[i]) * width
      val dy = (ring[i + 3] - ring[i + 1]) * LAT_METRES
      val along = (-(ax * dx + ay * dy) / (dx * dx + dy * dy).coerceAtLeast(1e-9)).coerceIn(0.0, 1.0)
      least = minOf(least, hypot(ax + along * dx, ay + along * dy))
    }
    return least
  }
}

private fun grid(lat: Double, lon: Double): List<Cell> {
  val east = SIDE / (LON_METRES * cos(lat * PI / 180))
  val north = SIDE / LAT_METRES
  val corners = listOf(-0.5 to -0.5, -0.5 to 0.5, 0.5 to 0.5, 0.5 to -0.5, -0.5 to -0.5)
  return (-CELLS..CELLS).flatMap { column ->
    (-CELLS..CELLS).map { row ->
      val ring = mutableListOf(lon + (column - 0.5) * east, lat + (row - 0.5) * north)
      corners.zipWithNext { (x1, y1), (x2, y2) ->
        for (piece in 1..3) {
          ring += lon + (column + x1 + (x2 - x1) * piece / 3) * east
          ring += lat + (row + y1 + (y2 - y1) * piece / 3) * north
        }
      }
      Cell(ring.toDoubleArray())
    }
  }
}

object SpikeAlerts {
  private var cells: List<Cell> = emptyList()
  private var current: Cell? = null
  private var track: AudioTrack? = null
  private var focus: AudioFocusRequest? = null
  private var lastFix = 0L
  private var lastLoad = 0L
  private var minute = 0L
  private var fixes = 0
  private var rough = 0
  private var longest = 0L
  private var alerts = 0

  private fun prefs(context: Context) = context.getSharedPreferences("spike", Context.MODE_PRIVATE)

  /** The log of the walk that runs, or else of the last one. */
  fun current(context: Context) = File(context.filesDir, prefs(context).getString("log", null) ?: EARLIER)

  /** Every walk on the phone, the newest first. */
  fun walks(context: Context): List<File> {
    val own = context.filesDir.listFiles { file -> file.name.startsWith("walk-") }.orEmpty()
    val earlier = File(context.filesDir, EARLIER)
    return own.sortedByDescending { it.name.removeSuffix(".txt") } + listOf(earlier).filter { it.exists() }
  }

  fun label(walk: File): String {
    val name = Regex("walk-(\\d{4})(\\d\\d)(\\d\\d)-(\\d\\d)(\\d\\d)(\\d\\d)(-\\d+)?\\.txt").matchEntire(walk.name)
      ?: return if (walk.name == EARLIER) "Walk of the earlier build" else walk.name
    val (year, month, day, hour, minute, second, again) = name.destructured
    return "$year-$month-$day $hour:$minute:$second$again"
  }

  fun running(context: Context) = prefs(context).getBoolean("running", false)

  private fun loadEveryMs(context: Context) = prefs(context).getLong("loadEvery", LOAD_EVERY_S) * 1000

  fun url(context: Context) = prefs(context).getString("url", null) ?: SPIKE_URL

  @Synchronized
  fun lines(walk: File): List<String> = if (walk.exists()) walk.readLines() else emptyList()

  fun note(context: Context, text: String) = write(current(context), text)

  @Synchronized
  private fun write(walk: File, text: String) {
    val time = SimpleDateFormat("HH:mm:ss.SSS", Locale.US).format(Date())
    walk.appendText("$time $text\n")
  }

  /** The whole of a walk, as it is shown, copied and shared. */
  @Synchronized
  fun text(walk: File): String {
    val lines = lines(walk)
    return "Spike walk ${label(walk)}\n\n${summary(lines)}\n\nLog, oldest first:\n${lines.joinToString("\n")}\n"
  }

  private fun newWalk(context: Context): File {
    val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())
    var walk = File(context.filesDir, "walk-$stamp.txt")
    var again = 1
    while (!walk.createNewFile()) walk = File(context.filesDir, "walk-$stamp-${++again}.txt")
    return walk
  }

  @Synchronized
  fun start(context: Context, url: String?, loadEvery: Long = LOAD_EVERY_S) {
    if (running(context)) return
    prefs(context).edit().clear().putBoolean("running", true).putString("url", url)
      .putString("log", newWalk(context).name).putLong("loadEvery", loadEvery).commit()
    reset()
    alerts = 0
    note(context, "START Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}), " +
      "${Build.MANUFACTURER} ${Build.MODEL}, target ${context.applicationInfo.targetSdkVersion}")
    note(context, "state ${state(context)}")
    load(context, "start")
  }

  @Synchronized
  fun stop(context: Context) {
    note(context, "STOP fixes $fixes, too poor $rough, longest gap ${longest / 1000} s")
    prefs(context).edit().putBoolean("running", false).commit()
    track?.release()
    track = null
    abandon(context)
    reset()
  }

  private fun reset() {
    cells = emptyList()
    current = null
    lastFix = 0
    minute = 0
    fixes = 0
    rough = 0
    longest = 0
  }

  /** Called by the recorder service on its own thread, inside the location callback. */
  @Synchronized
  fun onFix(context: Context, location: Location) {
    if (!running(context)) return
    val now = SystemClock.elapsedRealtime()
    abandon(context)
    if (lastFix > 0) {
      val gap = now - lastFix
      longest = maxOf(longest, gap)
      if (gap > GAP_MS) note(context, "GAP no position for ${gap / 1000} s | ${state(context)}")
    }
    lastFix = now
    fixes++
    if (minute == 0L) minute = now
    if (now - minute >= 60_000) {
      minute = now
      note(context, "ALIVE fixes $fixes, too poor $rough, longest gap ${longest / 1000} s | ${state(context)}")
    }
    if (now - lastLoad >= loadEveryMs(context)) load(context, "timer")
    if (!location.hasAccuracy() || location.accuracy > MAX_ACCURACY) {
      rough++
      return
    }
    compare(context, location)
  }

  private fun compare(context: Context, location: Location) {
    val began = SystemClock.elapsedRealtimeNanos()
    val lon = location.longitude
    val lat = location.latitude
    val prefs = prefs(context)
    if (cells.isEmpty()) {
      val restored = prefs.contains("lat")
      if (!restored) {
        prefs.edit().putLong("lat", lat.toRawBits()).putLong("lon", lon.toRawBits()).commit()
      }
      cells = grid(
        Double.fromBits(prefs.getLong("lat", 0)),
        Double.fromBits(prefs.getLong("lon", 0)),
      )
      current = cells.firstOrNull { it.holds(lon, lat) }
      // The count goes on after a restart of the process.
      alerts = lines(current(context)).count { " ALERT " in it }
      note(context, "GRID ${cells.size} squares of ${SIDE.toInt()} m held${if (restored) ", rebuilt after a restart" else ""}")
      return
    }
    val held = current
    if (held != null && held.holds(lon, lat)) return
    // Past the line by more than the accuracy, or it is not a crossing yet.
    val past = held?.metresFrom(lon, lat)
    if (past != null && past <= location.accuracy) return
    current = cells.firstOrNull { it.holds(lon, lat) } ?: return
    alert(context, location, past ?: 0.0, began)
  }

  private fun alert(context: Context, location: Location, past: Double, began: Long) {
    val decided = SystemClock.elapsedRealtimeNanos()
    alerts++
    val kind = "ABC"[(alerts - 1) % 3]
    val fix = location.elapsedRealtimeNanos
    val before = state(context)
    val sound = when (kind) {
      'A' -> play(context, 2, AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
      'B' -> play(context, 3, AudioAttributes.USAGE_NOTIFICATION)
      else -> post(context)
    }
    val time = SimpleDateFormat("HH:mm:ss.SSS", Locale.US).format(Date(location.time))
    note(
      context,
      "ALERT $alerts $kind | position $time | decided +${seconds(decided - fix)} s | $sound.".let {
        it.replace("@", seconds(SystemClock.elapsedRealtimeNanos() - fix))
      } + " ${past.toInt()} m past the line, accuracy ${location.accuracy.toInt()} m, " +
        "compare ${(decided - began) / 1000} us | $before",
    )
    if (alerts == 1) {
      val js = Thread.getAllStackTraces().keys.any { it.name.startsWith("mqt") }
      note(context, "JavaScript thread in this process: ${if (js) "yes" else "no"}")
    }
  }

  private fun seconds(nanos: Long) = String.format(Locale.US, "%.3f", nanos / 1e9)

  /** Plays beeps and waits until the mixer has begun to take them, at most 1.5 s. */
  private fun play(context: Context, beeps: Int, usage: Int): String {
    val attributes = AudioAttributes.Builder()
      .setUsage(usage)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    val beep = RATE * 150 / 1000
    val step = RATE * 250 / 1000
    val samples = ShortArray(beeps * step) { i ->
      if (i % step < beep) (sin(2 * PI * 1000 * i / RATE) * 24_000).toInt().toShort() else 0
    }
    val began = SystemClock.elapsedRealtimeNanos()
    val granted = request(context, attributes)
    track?.release()
    val made = AudioTrack.Builder()
      .setAudioAttributes(attributes)
      .setAudioFormat(
        AudioFormat.Builder()
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setSampleRate(RATE)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build(),
      )
      .setBufferSizeInBytes(samples.size * 2)
      .setTransferMode(AudioTrack.MODE_STATIC)
      .build()
    track = made
    made.write(samples, 0, samples.size)
    made.play()
    while (made.playbackHeadPosition == 0) {
      if (SystemClock.elapsedRealtimeNanos() - began > 1_500_000_000) {
        return "NO SOUND START within 1.5 s, focus $granted"
      }
      Thread.sleep(5)
    }
    return "sound +@ s, focus $granted"
  }

  private fun request(context: Context, attributes: AudioAttributes): String {
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val result = if (Build.VERSION.SDK_INT >= 26) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(attributes)
        .build()
      focus = request
      audio.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      audio.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    }
    return if (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) "granted" else "REFUSED"
  }

  /** Given up at the next position, so that other audio comes back. */
  private fun abandon(context: Context) {
    val request = focus ?: return
    if (Build.VERSION.SDK_INT >= 26) {
      (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).abandonAudioFocusRequest(request)
    }
    focus = null
  }

  private fun post(context: Context): String {
    val manager = NotificationManagerCompat.from(context)
    manager.createNotificationChannel(
      NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_DEFAULT)
        .setName("Spike alerts")
        .setVibrationEnabled(false)
        .build(),
    )
    return try {
      manager.notify(
        100 + alerts,
        NotificationCompat.Builder(context, CHANNEL)
          .setSmallIcon(R.drawable.recorder_notification)
          .setContentTitle("Spike alert $alerts")
          .setContentText("A line of the test grid was crossed.")
          .setTimeoutAfter(10_000)
          .build(),
      )
      "notification posted +@ s (start of its sound not measurable)"
    } catch (e: SecurityException) {
      "NOTIFICATION NOT ALLOWED"
    }
  }

  /** On a thread of its own and without a wake lock, as the app holds no permission for one. */
  fun load(context: Context, why: String) {
    lastLoad = SystemClock.elapsedRealtime()
    val address = url(context)
    // The walk that asked, also when another has begun by the time of the answer.
    val walk = current(context)
    val before = state(context)
    thread(name = "spike-load") {
      val began = SystemClock.elapsedRealtime()
      val result = try {
        val connection = URL(address).openConnection() as HttpURLConnection
        connection.connectTimeout = 20_000
        connection.readTimeout = 20_000
        connection.useCaches = false
        connection.setRequestProperty("User-Agent", "mkfa-spike")
        try {
          val status = connection.responseCode
          val bytes = connection.inputStream.use { it.readBytes().size }
          "${if (status == 200) "ok" else "FAILED"} status $status, $bytes bytes"
        } finally {
          connection.disconnect()
        }
      } catch (e: Exception) {
        "FAILED ${e.javaClass.simpleName}"
      }
      write(walk, "LOAD ($why) $result in ${SystemClock.elapsedRealtime() - began} ms | at start: $before")
    }
  }

  fun state(context: Context): String {
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val battery = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
    val parts = mutableListOf(if (power.isInteractive) "screen on" else "screen off")
    if (Build.VERSION.SDK_INT >= 23) {
      if (power.isDeviceIdleMode) parts += "DOZE"
      if (battery.isCharging) parts += "charging"
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
      parts += "dnd " + listOf("unknown", "off", "priority", "total silence", "alarms only")
        .getOrElse(manager.currentInterruptionFilter) { "?" }
    }
    if (Build.VERSION.SDK_INT >= 33 && power.isDeviceLightIdleMode) parts += "LIGHT DOZE"
    if (power.isPowerSaveMode) {
      parts += "BATTERY SAVER" +
        if (Build.VERSION.SDK_INT >= 28) " (location mode ${power.locationPowerSaveMode})" else ""
    }
    parts += "ringer " + listOf("silent", "vibrate", "normal").getOrElse(audio.ringerMode) { "?" }
    parts += "media ${audio.getStreamVolume(AudioManager.STREAM_MUSIC)}"
    parts += "notif ${audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION)}"
    parts += "battery ${battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)}%"
    return parts.joinToString(", ")
  }

  /** What the walk showed, worked out from the log so that it outlives the process. */
  private fun summary(lines: List<String>): String {
    val delays = lines.filter { " ALERT " in it }
      .mapNotNull { Regex("sound \\+([0-9.]+) s").find(it)?.groupValues?.get(1)?.toDouble() }
      .sorted()
    val alerts = lines.count { " ALERT " in it }
    val loads = lines.filter { " LOAD (" in it }
    val gaps = lines.mapNotNull {
      Regex("longest gap ([0-9]+) s").find(it)?.groupValues?.get(1)?.toInt()
        ?: Regex("GAP no position for ([0-9]+) s").find(it)?.groupValues?.get(1)?.toInt()
    }
    val off = lines.count { " ALERT " in it && "screen off" in it }
    return listOf(
      "Alerts: $alerts ($off with the screen off)",
      "Position to sound (A, B): " +
        if (delays.isEmpty()) "none yet" else "median ${delays[delays.size / 2]} s, worst ${delays.last()} s",
      "No sound start or refused: " +
        lines.count { "NO SOUND" in it || "REFUSED" in it || "NOT ALLOWED" in it },
      "Longest gap between positions: ${gaps.maxOrNull() ?: 0} s",
      "Loads: ${loads.count { ") ok " in it }} ok, ${loads.count { ") FAILED" in it }} failed",
      "Restarts of the app's process: ${lines.count { "rebuilt after a restart" in it }}",
      "Last line written: ${lines.lastOrNull()?.take(8) ?: "none"}",
    ).joinToString("\n")
  }
}
