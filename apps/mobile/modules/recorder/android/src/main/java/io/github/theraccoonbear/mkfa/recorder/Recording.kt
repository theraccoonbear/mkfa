package io.github.theraccoonbear.mkfa.recorder

/** One fix as the platform gave it; null where it gave nothing. Units as in packages/core. */
data class Fix(
  val time: Long,
  val lat: Double,
  val lon: Double,
  val accuracy: Double? = null,
  /** Metres above the WGS84 ellipsoid. */
  val altitude: Double? = null,
  val altitudeAccuracy: Double? = null,
  val speed: Double? = null,
  val speedAccuracy: Double? = null,
)

data class StoredFix(val id: Long, val segment: Long, val fix: Fix)

/** Why a segment began. IMPORT: it comes from a file, like all others of its recording. */
enum class Cause { START, RESUME, RESTART, IMPORT }

/** Without an end, a segment was cut off: the process died before it could write one. */
data class Segment(val id: Long, val cause: Cause, val startedAt: Long, val endedAt: Long?)

data class Recording(
  val id: Long,
  val startedAt: Long,
  val endedAt: Long?,
  val segments: List<Segment>,
)

/** A finished recording that is not in the store yet, with its fixes in their order. */
class NewRecording(val startedAt: Long, val endedAt: Long, val segments: List<NewSegment>)

class NewSegment(val startedAt: Long, val endedAt: Long, val fixes: Sequence<Fix>)

/** Numbers that TypeScript has calculated; [version] tells which calculation it was. */
data class Summary(val version: String, val distance: Double, val duration: Long)

data class FinishedRecording(
  val id: Long,
  val startedAt: Long,
  val endedAt: Long,
  val summary: Summary?,
)

enum class Status { IDLE, RECORDING, PAUSED, INTERRUPTED }

/**
 * What the app may claim. The database alone cannot tell a running recording
 * from one that was cut off, so the service has to be alive as well.
 */
fun statusOf(unfinished: Recording?, serviceActive: Boolean): Status = when {
  unfinished == null -> Status.IDLE
  unfinished.segments.last().endedAt != null -> Status.PAUSED
  serviceActive -> Status.RECORDING
  else -> Status.INTERRUPTED
}
