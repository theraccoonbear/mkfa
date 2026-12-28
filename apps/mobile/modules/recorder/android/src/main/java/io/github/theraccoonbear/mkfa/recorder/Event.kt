package io.github.theraccoonbear.mkfa.recorder

/**
 * What is noted beside the fixes, and every field its value may have (ADR-1159).
 * None may tell a place: no position, and no number or direction of a satellite.
 */
enum class EventKind(val key: String, vararg val fields: String) {
  LOCATION_OFF("locationOff"),
  LOCATION_ON("locationOn"),
  STORAGE_FAILED("storageFailed"),
  STORAGE_WORKS("storageWorks", "late", "lost"),
  RECEIVER_STARTED("receiverStarted"),
  RECEIVER_STOPPED("receiverStopped"),
  NO_FIX("noFix", "lastFix", "length", "slept", "satellites", "power"),
  FIXES_BACK("fixesBack", "lastFix", "length", "slept", "satellites", "power"),
  POWER("power", "powerSave", "locationMode", "doze", "lightDoze", "screenOn"),
  PROCESS_ENDED("processEnded", "reason", "status", "endedAt"),
  PAUSE("pause", "source"),

  /** The last one that a recording can have: the limit was reached. */
  LIMIT("limit"),
}

/** Times are of the phone's clock; a null in [value] is something that is not known. */
data class Event(
  val recording: Long,
  val segment: Long,
  val time: Long,
  val kind: EventKind,
  val value: Map<String, Any?> = emptyMap(),
)

/** [value] is JSON. */
data class StoredEvent(
  val id: Long,
  val segment: Long,
  val time: Long,
  val kind: String,
  val value: String,
)

/** Milliseconds since the boot: [elapsed] goes on while the processor sleeps, [uptime] does not. */
data class Moment(val elapsed: Long, val uptime: Long)

/** Without a fix for so long, there is a gap. */
const val SILENCE_MS = 5000L

/** Finds the gaps between fixes, and the fixes that could not be stored. */
class FixWatch(private var since: Moment) {
  /** By the satellites' clock, as it is stored. */
  private var lastFix: Long? = null
  private var silent = false
  private var failed = 0

  /** How long to wait until [check] can find a gap, or null when it already has. */
  fun remaining(now: Moment): Long? =
    if (silent) null else (SILENCE_MS - (now.elapsed - since.elapsed)).coerceAtLeast(1)

  /** The beginning of a gap, once. */
  fun check(now: Moment): Pair<EventKind, Map<String, Any?>>? {
    if (silent || now.elapsed - since.elapsed < SILENCE_MS) return null
    silent = true
    return EventKind.NO_FIX to gap(now)
  }

  /**
   * What there is to note about a fix that came at [now]. With it those before are stored too that
   * could not be, but for the [lost] ones.
   */
  fun fix(now: Moment, time: Long, stored: Boolean, lost: Int = 0): List<Pair<EventKind, Map<String, Any?>>> =
    buildList {
      // After a sleep the fix can come before the check.
      check(now)?.let(::add)
      if (silent) add(EventKind.FIXES_BACK to gap(now))
      since = now
      lastFix = time
      silent = false
      if (!stored) {
        if (failed++ == 0) add(EventKind.STORAGE_FAILED to emptyMap())
      } else if (failed > 0) {
        add(EventKind.STORAGE_WORKS to mapOf("late" to failed - lost, "lost" to lost))
        failed = 0
      }
    }

  private fun gap(now: Moment): Map<String, Any?> {
    val length = now.elapsed - since.elapsed
    return mapOf(
      "lastFix" to lastFix,
      "length" to length,
      "slept" to (length - (now.uptime - since.uptime)).coerceAtLeast(0),
    )
  }
}

/** The names of the constants REASON_ of ApplicationExitInfo, whose values are 0 to 18. */
private val EXIT_REASONS = listOf(
  "unknown", "exitSelf", "signaled", "lowMemory", "crash", "crashNative", "anr",
  "initializationFailure", "permissionChange", "excessiveResourceUsage", "userRequested",
  "userStopped", "dependencyDied", "other", "freezer", "packageStateChange", "packageUpdated",
  "memoryLimiter", "anomaly",
)

fun exitReason(code: Int): String = EXIT_REASONS.getOrNull(code) ?: "code $code"

/** The names of the constants LOCATION_MODE_ of PowerManager, whose values are 0 to 4. */
private val LOCATION_MODES = listOf(
  "noChange", "gpsDisabledWhenScreenOff", "allDisabledWhenScreenOff", "foregroundOnly",
  "throttleRequestsWhenScreenOff",
)

fun locationMode(code: Int): String = LOCATION_MODES.getOrNull(code) ?: "code $code"
