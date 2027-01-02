package io.github.theraccoonbear.mkfa.recorder

/** Where a place in a list, or the list itself, came from. Stored by its key. */
enum class Origin(val key: String) {
  /** A Google Takeout export. Only what comes from here may be removed by a later one. */
  EXPORT("export"),

  /** Shared from Google Maps, or a list made for that. */
  SHARE("share"),

  /** Saved or made in mkfa itself. */
  MKFA("mkfa"),
}

/** One entry of a list in an export, with what its address says. */
data class NewPlace(
  /** The second id in the address, by which Google names the place. */
  val cid: String? = null,
  val cellId: String? = null,
  /** As in the file, to open it in Google Maps. */
  val url: String? = null,
  /** The name in the address. */
  val name: String? = null,
  val title: String? = null,
  val note: String? = null,
  /** A list in JSON. */
  val tags: String? = null,
  val comment: String? = null,
  /** An exact position and what else a source knows. Never the hint in the first id. */
  val facts: List<Fact> = emptyList(),
)

/** What one source knows about a place. */
data class Fact(
  val source: String,
  val lat: Double? = null,
  val lon: Double? = null,
  val address: String? = null,
  /** A list in JSON. */
  val kinds: String? = null,
)

data class NewList(
  val name: String,
  val description: String?,
  /** When the export was made, if that is known. */
  val exportedAt: Long?,
  /** The stored list whose exported places these replace. */
  val replaces: Long?,
  val places: List<NewPlace>,
)

data class SavedList(
  val id: Long,
  val name: String,
  val description: String?,
  val exportedAt: Long?,
  val places: Int,
  /** The key of what made it. Only a list of mkfa's own has a name that an export never looks for. */
  val origin: String = Origin.EXPORT.key,
)

/** A place as it is in one list. */
data class SavedPlace(
  /** Of the place, which is the same in each list that it is in. */
  val id: Long,
  val title: String?,
  val note: String?,
  val url: String?,
  val tags: String?,
  val comment: String?,
  /** What became of looking for its kind and position, by the key; null before that was tried. */
  val lookup: String?,
  val facts: List<Fact>,
  /** What was shared, as it came. */
  val text: String? = null,
  /** Places of the data that it may be, the best first. A list in JSON. */
  val candidates: String? = null,
  /** What the user says, in JSON, by the field. */
  val corrections: Map<String, String> = emptyMap(),
)

/** What the user says about one field of a place, in JSON. Without a value it is taken back. */
data class Correction(val place: Long, val field: String, val value: String?)

/** What a place is looked up by, and what the last result was made with (ADR-1211). */
data class PlaceToLookUp(
  val id: Long,
  val name: String?,
  val cellId: String?,
  val facts: List<Fact>,
  /** Null before it was looked up. */
  val version: String?,
)

/** What became of looking up a place in the data of the app. */
data class Lookup(
  val place: Long,
  /** The result by its key, as `MatchResult` in packages/core. */
  val state: String,
  /** The data, the matching and the place that the result was made with. */
  val version: String,
  val confidence: Double?,
  /** A list in JSON. */
  val candidates: String?,
  /** Their sources are among [Lookup.SOURCES]. */
  val facts: List<Fact>,
) {
  companion object {
    /** Facts that only a lookup writes: from the data, and from the words of the name. */
    val SOURCES = listOf("data", "name")
  }
}

/** Where a shared place is now, and what it takes to undo that. */
data class SharedPlace(
  val list: SavedList,
  val place: Long,
  /** False when the place was in the list already: then nothing has changed. */
  val isNew: Boolean,
  /** When the user had taken it out of the list before. */
  val removedAt: Long?,
  val isNewList: Boolean,
)
