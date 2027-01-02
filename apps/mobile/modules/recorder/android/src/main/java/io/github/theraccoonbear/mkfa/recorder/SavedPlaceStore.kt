package io.github.theraccoonbear.mkfa.recorder

import android.content.Context
import android.database.Cursor
import android.database.DatabaseErrorHandler
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteDatabaseCorruptException
import android.database.sqlite.SQLiteOpenHelper
import android.location.Location
import android.os.SystemClock
import java.io.File

/**
 * Entry N brings the schema from version N to N + 1. Append only, as for the recordings.
 */
val PLACE_MIGRATIONS: List<List<String>> = listOf(
  listOf(
    """CREATE TABLE list (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      origin TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      used_at INTEGER,
      exported_at INTEGER
    )""",
    """CREATE TABLE place (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cid TEXT UNIQUE,
      cell_id TEXT,
      url TEXT,
      name TEXT,
      created_at INTEGER NOT NULL
    )""",
    "CREATE INDEX place_by_url ON place (url)",
    // A place in a list, as its source has it. `text` is what was shared, as it came. One that
    // the user has taken out stays with removed_at, so that the next export does not bring it back.
    """CREATE TABLE membership (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      list_id INTEGER NOT NULL REFERENCES list (id) ON DELETE CASCADE,
      place_id INTEGER NOT NULL REFERENCES place (id) ON DELETE CASCADE,
      origin TEXT NOT NULL,
      title TEXT,
      note TEXT,
      url TEXT,
      tags TEXT,
      comment TEXT,
      text TEXT,
      added_at INTEGER NOT NULL,
      exported_at INTEGER,
      removed_at INTEGER,
      UNIQUE (list_id, place_id)
    )""",
    "CREATE INDEX membership_by_place ON membership (place_id)",
    // What a source knows, a row for each source.
    """CREATE TABLE fact (
      place_id INTEGER NOT NULL REFERENCES place (id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      source_version TEXT,
      source_id TEXT,
      name TEXT,
      lat REAL,
      lon REAL,
      address TEXT,
      kinds TEXT,
      found_at INTEGER NOT NULL,
      PRIMARY KEY (place_id, source)
    )""",
    // No row: not tried yet. Otherwise whether there was a match, none, or several, or the place
    // is outside the covered area.
    """CREATE TABLE lookup (
      place_id INTEGER PRIMARY KEY REFERENCES place (id) ON DELETE CASCADE,
      state TEXT NOT NULL,
      version TEXT NOT NULL,
      confidence REAL,
      candidates TEXT,
      tried_at INTEGER NOT NULL
    )""",
    // What the user says, apart from everything that an import or a lookup writes.
    """CREATE TABLE correction (
      place_id INTEGER NOT NULL REFERENCES place (id) ON DELETE CASCADE,
      field TEXT NOT NULL,
      value TEXT NOT NULL,
      corrected_at INTEGER NOT NULL,
      PRIMARY KEY (place_id, field)
    )""",
  ),
)

/**
 * The saved places on this device, in a file of their own: nothing here opens the one with the
 * recordings (ADR-1210). A damaged file is put aside and never deleted, as in ADR-1173. Values
 * reach SQLite only as bound arguments of execSQL, so that no error writes them to the log.
 */
class SavedPlaceStore(
  context: Context,
  path: String,
  /** How long a new file is used at least, in ms: a broken memory would fill up with files. */
  private val patience: Long = 60_000,
) : SQLiteOpenHelper(
    context, path, null, PLACE_MIGRATIONS.size,
    // Android's own handler deletes the file.
    DatabaseErrorHandler { },
  ) {
  private val files = DamagedFiles(context.getDatabasePath(path), File::renameTo)
  private var putAsideAt: Long? = null

  /** How many damaged files are kept. */
  val damaged: Int get() = files.count()

  init {
    setWriteAheadLoggingEnabled(true)
  }

  override fun onConfigure(db: SQLiteDatabase) = db.setForeignKeyConstraintsEnabled(true)

  override fun onCreate(db: SQLiteDatabase) {
    onUpgrade(db, 0, PLACE_MIGRATIONS.size)
    if (files.count() == 0) return
    // No id of a kept file comes again: others may remember them.
    listOf("list", "place").forEach {
      db.execSQL(
        "INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)",
        arrayOf<Any>(it, System.currentTimeMillis()),
      )
    }
  }

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
    PLACE_MIGRATIONS.subList(oldVersion, newVersion).flatten().forEach(db::execSQL)
  }

  /**
   * Every access is one transaction and goes through here, one after the other. Damage is tried
   * again with a new connection, and then again with a new file.
   */
  @Synchronized
  private fun <T> access(block: (SQLiteDatabase) -> T): T {
    if (files.isTornApart()) putAside(SQLiteDatabaseCorruptException("a log without its database"))
    try {
      return write(block)
    } catch (e: RuntimeException) {
      if (!isDamage(e)) throw e
    }
    close()
    try {
      return write(block)
    } catch (e: RuntimeException) {
      if (!isDamage(e)) throw e
      putAside(e)
    }
    return write(block)
  }

  /** When the file cannot be put aside, or the last one was just now, it stays as it is. */
  private fun putAside(damage: RuntimeException) {
    close()
    val now = SystemClock.elapsedRealtime()
    val isTooSoon = putAsideAt?.let { now - it < patience } == true
    if (isTooSoon || !files.keep()) throw damage
    putAsideAt = now
  }

  private fun isDamage(error: Throwable) =
    generateSequence(error) { it.cause }.any { it is SQLiteDatabaseCorruptException }

  /** In the order of their names. */
  fun lists(): List<SavedList> = access { db -> read(db, "name COLLATE NOCASE, id") }

  /** The ones used last for sharing first, then the others in the order of their names. */
  fun listsByUse(): List<SavedList> = access(::byUse)

  private fun byUse(db: SQLiteDatabase): List<SavedList> =
    read(db, "used_at IS NULL, used_at DESC, name COLLATE NOCASE, id")

  private fun read(db: SQLiteDatabase, order: String): List<SavedList> = db.rawQuery(
    """SELECT id, name, description, exported_at,
        (SELECT count(*) FROM membership WHERE list_id = list.id AND removed_at IS NULL),
        origin
      FROM list ORDER BY $order""",
    null,
  ).map {
    SavedList(it.getLong(0), it.getString(1), it.text(2), it.long(3), it.getInt(4), it.getString(5))
  }

  /** The places of a list in the order in which they came. */
  fun places(list: Long): List<SavedPlace> = access { db ->
    val facts = db.rawQuery(
      """SELECT place_id, source, lat, lon, address, kinds FROM fact
        WHERE place_id IN (SELECT place_id FROM membership WHERE list_id = ?) ORDER BY source""",
      arrayOf("$list"),
    ).map {
      it.getLong(0) to Fact(it.getString(1), it.double(2), it.double(3), it.text(4), it.text(5))
    }.groupBy({ it.first }, { it.second })
    val corrections = db.rawQuery(
      """SELECT place_id, field, value FROM correction
        WHERE place_id IN (SELECT place_id FROM membership WHERE list_id = ?)""",
      arrayOf("$list"),
    ).map { it.getLong(0) to (it.getString(1) to it.getString(2)) }.groupBy({ it.first }, { it.second })
    db.rawQuery(
      """SELECT place.id, coalesce(title, name), note, coalesce(membership.url, place.url), tags,
          comment, state, text, candidates
        FROM membership JOIN place ON place.id = membership.place_id
          LEFT JOIN lookup ON lookup.place_id = place.id
        WHERE list_id = ? AND removed_at IS NULL ORDER BY membership.id""",
      arrayOf("$list"),
    ).map {
      val id = it.getLong(0)
      SavedPlace(
        id, it.text(1), it.text(2), it.text(3), it.text(4), it.text(5), it.text(6),
        facts[id].orEmpty(), it.text(7), it.text(8), corrections[id].orEmpty().toMap(),
      )
    }
  }

  /**
   * Stores lists of an export, all of them or none, also when the process is killed. In a list that
   * is replaced, places that are not in the export go, unless they came another way. Returns the
   * ids of the lists in order.
   */
  fun import(lists: List<NewList>, now: Long): List<Long> = access { db ->
    lists.map { list ->
      val id = begin(db, list, now)
      val there = list.places.map { add(db, id, it, list.exportedAt, now) }.toSet()
      db.ids(
        "SELECT place_id FROM membership WHERE list_id = ? AND origin = ?", id, Origin.EXPORT.key,
      ).filter { it !in there }.forEach {
        // By its title a place without an id and an address is found when it comes back.
        db.execSQL(
          """UPDATE place SET name = coalesce(name,
            (SELECT title FROM membership WHERE list_id = ? AND place_id = place.id)) WHERE id = ?""",
          arrayOf(id, it),
        )
        db.execSQL("DELETE FROM membership WHERE list_id = ? AND place_id = ?", arrayOf(id, it))
        db.execSQL(DELETE_UNCORRECTED, arrayOf(it))
      }
      id
    }
  }

  private fun begin(db: SQLiteDatabase, list: NewList, now: Long): Long {
    val stored = list.replaces?.let { db.ids("SELECT id FROM list WHERE id = ?", it).firstOrNull() }
    if (stored != null) {
      db.execSQL(
        "UPDATE list SET description = ?, exported_at = ? WHERE id = ?",
        arrayOf<Any?>(list.description, list.exportedAt, stored),
      )
      return stored
    }
    db.execSQL(
      "INSERT INTO list (name, description, origin, created_at, exported_at) VALUES (?, ?, ?, ?, ?)",
      arrayOf<Any?>(list.name, list.description, Origin.EXPORT.key, now, list.exportedAt),
    )
    return db.lastId()
  }

  /** Returns the id of the place. */
  private fun add(db: SQLiteDatabase, list: Long, place: NewPlace, exportedAt: Long?, now: Long): Long {
    val id = find(db, list, place) ?: run {
      db.execSQL(
        "INSERT INTO place (cid, cell_id, url, name, created_at) VALUES (?, ?, ?, ?, ?)",
        arrayOf<Any?>(place.cid, place.cellId, place.url, place.name, now),
      )
      db.lastId()
    }
    db.execSQL(
      "INSERT OR IGNORE INTO membership (list_id, place_id, origin, added_at) VALUES (?, ?, ?, ?)",
      arrayOf<Any>(list, id, Origin.EXPORT.key, now),
    )
    db.execSQL(
      """UPDATE membership SET origin = ?, title = ?, note = ?, url = ?, tags = ?, comment = ?,
        exported_at = ? WHERE list_id = ? AND place_id = ?""",
      arrayOf<Any?>(
        Origin.EXPORT.key, place.title, place.note, place.url, place.tags, place.comment,
        exportedAt, list, id,
      ),
    )
    addFacts(db, id, place.facts, now)
    return id
  }

  private fun addFacts(db: SQLiteDatabase, place: Long, facts: List<Fact>, now: Long) = facts.forEach {
    db.execSQL(
      """INSERT OR REPLACE INTO fact (place_id, source, lat, lon, address, kinds, found_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)""",
      arrayOf<Any?>(place, it.source, it.lat, it.lon, it.address, it.kinds, now),
    )
  }

  /** The same place: by Google's id; without one by the address, and then by the name in the list. */
  private fun find(db: SQLiteDatabase, list: Long, place: NewPlace): Long? = when {
    place.cid != null -> db.ids("SELECT id FROM place WHERE cid = ?", place.cid)
    place.url != null -> db.ids("SELECT id FROM place WHERE cid IS NULL AND url = ?", place.url)
    place.title != null -> db.ids(
      "SELECT place_id FROM membership WHERE list_id = ? AND url IS NULL AND title = ?",
      list, place.title,
    ).ifEmpty {
      // One that was corrected, and has been in no list since.
      db.ids(
        """SELECT id FROM place WHERE cid IS NULL AND url IS NULL AND name = ?
          AND id NOT IN (SELECT place_id FROM membership)""",
        place.title,
      )
    }
    else -> emptyList()
  }.firstOrNull()

  /**
   * Stores a shared place in a list; without one, or when it is gone, in the one used last. If
   * there is none at all, one with the name [firstList] is made. `text` is kept as it came.
   */
  fun share(text: String, url: String, list: Long?, firstList: String, now: Long): SharedPlace =
    access { db -> share(db, text, url, list, firstList, now) }

  private fun share(
    db: SQLiteDatabase, text: String, url: String, list: Long?, firstList: String, now: Long,
  ): SharedPlace {
    val lists = byUse(db)
    val chosen = lists.find { it.id == list } ?: lists.firstOrNull()
    val listId = chosen?.id ?: run {
      db.execSQL(
        "INSERT INTO list (name, origin, created_at) VALUES (?, ?, ?)",
        arrayOf<Any>(firstList, Origin.SHARE.key, now),
      )
      db.lastId()
    }
    db.execSQL("UPDATE list SET used_at = ? WHERE id = ?", arrayOf<Any>(now, listId))
    val place = db.ids("SELECT id FROM place WHERE url = ?", url).firstOrNull() ?: run {
      db.execSQL("INSERT INTO place (url, created_at) VALUES (?, ?)", arrayOf<Any>(url, now))
      db.lastId()
    }
    val before = db.rawQuery(
      "SELECT removed_at FROM membership WHERE list_id = ? AND place_id = ?", arrayOf("$listId", "$place"),
    ).map { it.long(0) }
    val removedAt = before.firstOrNull()
    if (before.isEmpty()) {
      db.execSQL(
        "INSERT INTO membership (list_id, place_id, origin, url, text, added_at) VALUES (?, ?, ?, ?, ?, ?)",
        arrayOf<Any>(listId, place, Origin.SHARE.key, url, text, now),
      )
    } else if (removedAt != null) {
      db.execSQL(
        "UPDATE membership SET removed_at = NULL, origin = ?, text = ? WHERE list_id = ? AND place_id = ?",
        arrayOf<Any>(Origin.SHARE.key, text, listId, place),
      )
    }
    return SharedPlace(
      read(db, "id").first { it.id == listId }, place,
      isNew = before.isEmpty() || removedAt != null, removedAt, isNewList = chosen == null,
    )
  }

  /** Takes back what sharing has changed. */
  fun undo(shared: SharedPlace): Unit = access { db -> undo(db, shared) }

  private fun undo(db: SQLiteDatabase, shared: SharedPlace) {
    if (!shared.isNew) return
    val ids = arrayOf<Any>(shared.list.id, shared.place)
    if (shared.removedAt != null) {
      db.execSQL(
        "UPDATE membership SET removed_at = ? WHERE list_id = ? AND place_id = ?",
        arrayOf<Any>(shared.removedAt, *ids),
      )
    } else {
      db.execSQL("DELETE FROM membership WHERE list_id = ? AND place_id = ?", ids)
      db.execSQL(DELETE_UNCORRECTED, arrayOf(shared.place))
    }
    if (shared.isNewList) {
      db.execSQL(
        "DELETE FROM list WHERE id = ? AND id NOT IN (SELECT list_id FROM membership)",
        arrayOf(shared.list.id),
      )
    }
  }

  /** Puts a shared place into another list, and out of the first if sharing had put it there. */
  fun move(shared: SharedPlace, text: String, url: String, list: Long, now: Long): SharedPlace = access { db ->
    undo(db, shared)
    share(db, text, url, list, shared.list.name, now)
  }

  /** Makes an empty list, and returns its id. */
  fun make(name: String, now: Long): Long = access { db ->
    db.execSQL(
      "INSERT INTO list (name, origin, created_at) VALUES (?, ?, ?)", arrayOf<Any>(name, Origin.MKFA.key, now),
    )
    db.lastId()
  }

  /** Not one of an export: the next export finds its list by the name. */
  fun rename(list: Long, name: String): Unit = access { db ->
    db.execSQL(
      "UPDATE list SET name = ? WHERE id = ? AND origin <> ?", arrayOf<Any>(name, list, Origin.EXPORT.key),
    )
  }

  /**
   * The place with this name that was saved from the map here or next to it: the tiles of another
   * zoom have it a little elsewhere.
   */
  fun savedAt(name: String, lat: Double, lon: Double): Long? = access { db ->
    db.rawQuery(
      """SELECT place.id, lat, lon FROM place JOIN fact ON fact.place_id = place.id
        WHERE place.name = ? AND source = ? AND lat IS NOT NULL AND lon IS NOT NULL""",
      arrayOf(name, MAP),
    ).map { row ->
      val metres = FloatArray(1)
      Location.distanceBetween(lat, lon, row.getDouble(1), row.getDouble(2), metres)
      row.getLong(0) to metres[0]
    }.filter { it.second <= SAME_METRES }.minByOrNull { it.second }?.first
  }

  /** The lists that a place is in. */
  fun listsWith(place: Long): List<Long> = access { db ->
    db.ids("SELECT list_id FROM membership WHERE place_id = ? AND removed_at IS NULL", place)
  }

  /** Puts a place into a list, a new one without an id. Returns the id of the place. */
  fun save(list: Long, id: Long?, place: NewPlace, now: Long): Long = access { db ->
    val saved = id?.let { db.ids("SELECT id FROM place WHERE id = ?", it).firstOrNull() } ?: run {
      db.execSQL(
        "INSERT INTO place (url, name, created_at) VALUES (?, ?, ?)", arrayOf<Any?>(place.url, place.name, now),
      )
      db.lastId().also { addFacts(db, it, place.facts, now) }
    }
    db.execSQL(
      "INSERT OR IGNORE INTO membership (list_id, place_id, origin, added_at) VALUES (?, ?, ?, ?)",
      arrayOf<Any>(list, saved, Origin.MKFA.key, now),
    )
    db.execSQL(
      """UPDATE membership SET removed_at = NULL, origin = ?
        WHERE list_id = ? AND place_id = ? AND removed_at IS NOT NULL""",
      arrayOf<Any>(Origin.MKFA.key, list, saved),
    )
    db.execSQL("UPDATE list SET used_at = ? WHERE id = ?", arrayOf<Any>(now, list))
    saved
  }

  /** Stores what the user says, or takes it back: all of it or nothing. A place that is gone is left out. */
  fun correct(corrections: List<Correction>, now: Long): Unit = access { db ->
    corrections.forEach { (place, field, value) ->
      if (value == null) {
        db.execSQL("DELETE FROM correction WHERE place_id = ? AND field = ?", arrayOf<Any>(place, field))
      } else {
        db.execSQL(
          """INSERT OR REPLACE INTO correction (place_id, field, value, corrected_at)
            SELECT id, ?, ?, ? FROM place WHERE id = ?""",
          arrayOf<Any>(field, value, now, place),
        )
      }
    }
  }

  /** Takes a place out of a list. That it was there is kept: an export does not bring it back. */
  fun takeOut(list: Long, place: Long, now: Long): Unit = access { db ->
    db.execSQL(
      "UPDATE membership SET removed_at = ? WHERE list_id = ? AND place_id = ? AND removed_at IS NULL",
      arrayOf<Any>(now, list, place),
    )
  }

  /** Takes that back: everything about the place in the list is as it was. */
  fun putBack(list: Long, place: Long): Unit = access { db ->
    db.execSQL(
      "UPDATE membership SET removed_at = NULL WHERE list_id = ? AND place_id = ?", arrayOf<Any>(list, place),
    )
  }

  /** The texts of shared places that no name has been read from yet, by the id of the place. */
  fun unread(): Map<Long, String> = access { db ->
    db.rawQuery(
      """SELECT place_id, text FROM membership JOIN place ON place.id = place_id
        WHERE text IS NOT NULL AND place.name IS NULL ORDER BY membership.id""",
      null,
    ).map { it.getLong(0) to it.getString(1) }.toMap()
  }

  /**
   * Adds what a shared text or the user says. An id that another place has is left out: joining the two is for
   * the next export (#214).
   */
  fun describe(place: Long, known: NewPlace, now: Long): Unit = access { db ->
    if (db.ids("SELECT id FROM place WHERE id = ?", place).isEmpty()) return@access
    db.execSQL(
      "UPDATE place SET name = coalesce(?, name), cell_id = coalesce(cell_id, ?) WHERE id = ?",
      arrayOf<Any?>(known.name, known.cellId, place),
    )
    db.execSQL(
      "UPDATE place SET cid = ? WHERE id = ? AND cid IS NULL AND ? NOT IN (SELECT cid FROM place WHERE cid IS NOT NULL)",
      arrayOf<Any?>(known.cid, place, known.cid),
    )
    addFacts(db, place, known.facts, now)
  }

  /** The places that are in a list, with what they are looked up by. */
  fun toLookUp(): List<PlaceToLookUp> = access { db ->
    val facts = db.rawQuery(
      "SELECT place_id, source, lat, lon, address, kinds FROM fact ORDER BY source", null,
    ).map {
      it.getLong(0) to Fact(it.getString(1), it.double(2), it.double(3), it.text(4), it.text(5))
    }.groupBy({ it.first }, { it.second })
    // The name that the user sees in the first of the lists.
    db.rawQuery(
      """SELECT id, coalesce((SELECT title FROM membership WHERE place_id = place.id AND removed_at IS NULL
          AND title IS NOT NULL ORDER BY membership.id LIMIT 1), name), cell_id, version
        FROM place LEFT JOIN lookup ON lookup.place_id = place.id
        WHERE id IN (SELECT place_id FROM membership WHERE removed_at IS NULL) ORDER BY id""",
      null,
    ).map {
      val id = it.getLong(0)
      PlaceToLookUp(id, it.text(1), it.text(2), facts[id].orEmpty(), it.text(3))
    }
  }

  /**
   * Stores results in the place of earlier ones. What exports, sharing and the user say about a
   * place stays as it is, and a place that is gone meanwhile is left out.
   */
  fun storeLookups(lookups: List<Lookup>, now: Long): Unit = access { db ->
    lookups.forEach { lookup ->
      if (db.ids("SELECT id FROM place WHERE id = ?", lookup.place).isEmpty()) return@forEach
      require(lookup.facts.all { it.source in Lookup.SOURCES })
      db.execSQL(
        """INSERT OR REPLACE INTO lookup (place_id, state, version, confidence, candidates, tried_at)
          VALUES (?, ?, ?, ?, ?, ?)""",
        arrayOf<Any?>(lookup.place, lookup.state, lookup.version, lookup.confidence, lookup.candidates, now),
      )
      Lookup.SOURCES.forEach {
        db.execSQL("DELETE FROM fact WHERE place_id = ? AND source = ?", arrayOf<Any>(lookup.place, it))
      }
      addFacts(db, lookup.place, lookup.facts, now)
    }
  }

  /** Removes a list, and the places that are in no other. */
  fun remove(list: Long) = access { db ->
    val places = db.ids("SELECT place_id FROM membership WHERE list_id = ?", list)
    db.execSQL("DELETE FROM list WHERE id = ?", arrayOf(list))
    places.forEach { db.execSQL(DELETE_LEFT, arrayOf(it)) }
  }

  /** Removes everything that came from exports, and the places that are then in no list. */
  fun removeImported() = access { db ->
    val origin = arrayOf(Origin.EXPORT.key)
    db.execSQL("DELETE FROM membership WHERE origin = ?", origin)
    db.execSQL("DELETE FROM list WHERE origin = ? AND id NOT IN (SELECT list_id FROM membership)", origin)
    db.execSQL("DELETE FROM place WHERE id NOT IN (SELECT place_id FROM membership)")
  }

  companion object {
    /** The source of what the map says, as in src/places/store.ts. */
    private const val MAP = "map"
    private const val SAME_METRES = 30f
    private const val DELETE_LEFT =
      "DELETE FROM place WHERE id = ? AND NOT EXISTS (SELECT 1 FROM membership WHERE place_id = place.id)"

    /** What the user has corrected is kept, in case the place comes back. */
    private const val DELETE_UNCORRECTED =
      "$DELETE_LEFT AND NOT EXISTS (SELECT 1 FROM correction WHERE place_id = place.id)"

    @Volatile private var instance: SavedPlaceStore? = null

    /** The one of this process, beside the recordings, where Android never backs it up. */
    fun of(context: Context): SavedPlaceStore = instance ?: synchronized(this) {
      instance ?: SavedPlaceStore(
        context.applicationContext,
        File(context.noBackupFilesDir, "places.db").path,
      ).also { instance = it }
    }
  }
}

private fun SQLiteDatabase.ids(sql: String, vararg args: Any): List<Long> =
  rawQuery(sql, args.map { "$it" }.toTypedArray()).map { it.getLong(0) }

private fun SQLiteDatabase.lastId(): Long = ids("SELECT last_insert_rowid()").first()

private fun Cursor.text(column: Int) = if (isNull(column)) null else getString(column)

private fun Cursor.long(column: Int) = if (isNull(column)) null else getLong(column)

private fun Cursor.double(column: Int) = if (isNull(column)) null else getDouble(column)
