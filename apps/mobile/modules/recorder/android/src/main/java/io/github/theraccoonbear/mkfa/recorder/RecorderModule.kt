package io.github.theraccoonbear.mkfa.recorder

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private const val FIXES_PER_READ = 2000

class ImportedSegment : Record {
  @Field val startedAt: Long = 0
  @Field val endedAt: Long = 0
  @Field val fixes: Int = 0
}

class ImportedRecording : Record {
  @Field val startedAt: Long = 0
  @Field val endedAt: Long = 0
  @Field val segments: List<ImportedSegment> = emptyList()
}

/** The interface is described in modules/recorder/src/types.ts. */
class RecorderModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val permissions: Permissions
    get() = appContext.permissions ?: throw Exceptions.PermissionsModuleNotFound()
  private val store by lazy { RecordingStore.of(context) }
  private val events by lazy { EventStore.of(context) }

  override fun definition() = ModuleDefinition {
    Name("MkfaRecorder")

    AsyncFunction("access") { promise: Promise -> answerAccess(promise) }

    AsyncFunction("requestAccess") { promise: Promise ->
      // Android ignores a request for the precise location alone.
      val wanted = listOf(
        Manifest.permission.ACCESS_FINE_LOCATION,
        Manifest.permission.ACCESS_COARSE_LOCATION,
      ) + if (Build.VERSION.SDK_INT >= 33) listOf(Manifest.permission.POST_NOTIFICATIONS) else emptyList()
      permissions.askForPermissions({ answerAccess(promise) }, *wanted.toTypedArray())
    }

    // Without the question about notifications, which only a recording needs.
    AsyncFunction("requestLocation") { promise: Promise ->
      permissions.askForPermissions(
        { answerAccess(promise) },
        Manifest.permission.ACCESS_FINE_LOCATION,
        Manifest.permission.ACCESS_COARSE_LOCATION,
      )
    }

    AsyncFunction("position") { promise: Promise ->
      check(hasPreciseLocation(context)) { "no permission for the precise location" }
      // Ends by itself after 30 s without a fix.
      LocationManagerCompat.getCurrentLocation(
        context.getSystemService(Context.LOCATION_SERVICE) as LocationManager,
        LocationManager.GPS_PROVIDER,
        null as CancellationSignal?,
        ContextCompat.getMainExecutor(context),
      ) { location: Location? ->
        promise.resolve(
          location?.takeIf { it.hasAccuracy() }?.let {
            mapOf("lat" to it.latitude, "lon" to it.longitude, "accuracy" to it.accuracy.toDouble())
          },
        )
      }
    }

    AsyncFunction("openLocationSettings") {
      context.startActivity(
        Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }

    AsyncFunction("state") {
      val unfinished = store.unfinished()
      present(
        "status" to statusOf(unfinished, RecorderService.active).name.lowercase(),
        "recording" to unfinished?.toMap(),
        "problem" to when (RecorderService.problem) {
          Problem.LOCATION_OFF -> "locationOff"
          Problem.STORAGE -> "storage"
          null -> null
        },
        "damagedFiles" to store.damaged.takeIf { it > 0 },
      )
    }

    AsyncFunction("start") { record { store.start(it) } }

    AsyncFunction("resume") {
      check(statusOf(store.unfinished(), RecorderService.active) != Status.RECORDING) { "already recording" }
      record { store.continueRecording(Cause.RESUME, it) }
    }

    AsyncFunction("pause") {
      val recording = store.unfinished()
      check(recording != null && statusOf(recording, RecorderService.active) == Status.RECORDING) {
        "not recording"
      }
      val now = System.currentTimeMillis()
      store.pause(now)
      RecorderService.stop(context)
      // The only source until the notification has a button.
      val source = mapOf("source" to "button")
      val (id, segment) = store.current(recording.id, recording.segments.last().id)
      events.add(Event(id, segment, now, EventKind.PAUSE, source))
    }

    AsyncFunction("stop") {
      val recording = store.unfinished()
      val cutOff = statusOf(recording, RecorderService.active) == Status.INTERRUPTED
      store.finish(System.currentTimeMillis(), cutOff).also {
        RecorderService.stop(context)
        if (it == null && recording != null) {
          events.remove(store.current(recording.id, recording.segments.last().id).first)
          events.prune(store::ids)
        }
      }
    }

    AsyncFunction("finished") {
      store.finished().map { (id, startedAt, endedAt, summary) ->
        present(
          "id" to id,
          "startedAt" to startedAt,
          "endedAt" to endedAt,
          "summary" to summary?.let {
            mapOf("version" to it.version, "distance" to it.distance, "duration" to it.duration)
          },
        )
      }
    }

    AsyncFunction("find") { recording: Long -> store.find(recording)?.toMap() }

    AsyncFunction("saveSummary") { recording: Long, version: String, distance: Double, duration: Long ->
      store.saveSummary(recording, Summary(version, distance, duration))
    }

    AsyncFunction("remove") { recording: Long ->
      store.remove(recording)
      events.remove(recording)
      events.prune(store::ids)
    }

    AsyncFunction("events") { recording: Long ->
      events.of(recording)?.map { (id, segment, time, kind, value) ->
        mapOf("id" to id, "segment" to segment, "time" to time, "kind" to kind, "value" to value)
      }
    }

    // On a thread of its own: the module's own one goes on answering in the meantime.
    // The lists hold the fixes of all recordings; an altitude that is not known is NaN.
    AsyncFunction("add") Coroutine {
        recordings: List<ImportedRecording>,
        time: DoubleArray,
        lat: DoubleArray,
        lon: DoubleArray,
        altitude: DoubleArray,
      ->
      withContext(Dispatchers.IO) {
        var next = 0
        store.import(
          recordings.map { recording ->
            NewRecording(
              recording.startedAt,
              recording.endedAt,
              recording.segments.map { segment ->
                val from = next
                next += segment.fixes
                NewSegment(
                  segment.startedAt,
                  segment.endedAt,
                  (from until next).asSequence().map {
                    Fix(time[it].toLong(), lat[it], lon[it], altitude = altitude[it].takeUnless(Double::isNaN))
                  },
                )
              },
            )
          },
        )
      }
    }

    // Also on a thread of its own: the other app may take its time.
    AsyncFunction("readForeignText") Coroutine { uri: String, limit: Int ->
      withContext(Dispatchers.IO) { readForeignText(context, Uri.parse(uri), limit) }
    }

    AsyncFunction("fixes") { recording: Long, after: Long ->
      store.fixes(recording, after, FIXES_PER_READ).map { (id, segment, fix) ->
        present(
          "id" to id,
          "segment" to segment,
          "time" to fix.time,
          "lat" to fix.lat,
          "lon" to fix.lon,
          "accuracy" to fix.accuracy,
          "altitude" to fix.altitude,
          "altitudeAccuracy" to fix.altitudeAccuracy,
          "speed" to fix.speed,
          "speedAccuracy" to fix.speedAccuracy,
        )
      }
    }
  }

  private fun record(begin: (Long) -> Unit) {
    check(hasPreciseLocation(context)) { "no permission for the precise location" }
    begin(System.currentTimeMillis())
    RecorderService.start(context)
  }

  private fun answerAccess(promise: Promise) = permissions.getPermissions(
    { answer ->
      val locations = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
      promise.resolve(
        mapOf(
          "location" to when {
            hasPreciseLocation(context) -> "precise"
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
              PackageManager.PERMISSION_GRANTED -> "approximate"
            else -> "none"
          },
          "canAskAgain" to (answer[Manifest.permission.ACCESS_FINE_LOCATION]?.canAskAgain ?: true),
          "hasReceiver" to (LocationManager.GPS_PROVIDER in locations.allProviders),
          "locationOn" to locations.isProviderEnabled(LocationManager.GPS_PROVIDER),
          "notifications" to NotificationManagerCompat.from(context).areNotificationsEnabled(),
        ),
      )
    },
    Manifest.permission.ACCESS_FINE_LOCATION,
  )
}

private fun Recording.toMap() = present(
  "id" to id,
  "startedAt" to startedAt,
  "endedAt" to endedAt,
  "imported" to segments.any { it.cause == Cause.IMPORT }.takeIf { it },
  "segments" to segments.map {
    present(
      "id" to it.id,
      "cause" to it.cause.name,
      "startedAt" to it.startedAt,
      "endedAt" to it.endedAt,
    )
  },
)

/** What is not known is left out, not null, as in packages/core. */
private fun present(vararg entries: Pair<String, Any?>) = entries.toMap().filterValues { it != null }
