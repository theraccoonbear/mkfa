package io.github.theraccoonbear.mkfa.recorder

import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.database.sqlite.SQLiteStatement
import java.io.File

/**
 * Entry N brings the schema from version N to N + 1. Append only: an entry that
 * has been released has already run on somebody's recordings.
 */
val MIGRATIONS: List<List<String>> = listOf(
  listOf(
    """CREATE TABLE recording (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at INTEGER NOT NULL,
      ended_at INTEGER
    )""",
    "CREATE UNIQUE INDEX one_unfinished_recording ON recording (ended_at IS NULL) WHERE ended_at IS NULL",
    """CREATE TABLE segment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recording_id INTEGER NOT NULL REFERENCES recording (id) ON DELETE CASCADE,
      cause TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      ended_at INTEGER
    )""",
    "CREATE INDEX segment_by_recording ON segment (recording_id)",
    """CREATE TABLE fix (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      segment_id INTEGER NOT NULL REFERENCES segment (id) ON DELETE CASCADE,
      time INTEGER NOT NULL,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      accuracy REAL,
      altitude REAL,
      altitude_accuracy REAL,
      speed REAL,
      speed_accuracy REAL
    )""",
    "CREATE INDEX fix_by_segment ON fix (segment_id)",
  ),
  // What TypeScript has calculated from the fixes, and the version of that calculation.
  listOf(
    "ALTER TABLE recording ADD COLUMN summary_version TEXT",
    "ALTER TABLE recording ADD COLUMN distance REAL",
    "ALTER TABLE recording ADD COLUMN duration INTEGER",
  ),
)

/**
 * The recordings on this device. Values reach SQLite only as bound arguments of
 * execSQL: SQLiteDatabase.insert() would write them to the log when it fails.
 */
class RecordingStore(
  context: Context,
  path: String,
  private val migrations: List<List<String>> = MIGRATIONS,
) : SQLiteOpenHelper(context, path, null, migrations.size) {
  init {
    setWriteAheadLoggingEnabled(true)
  }

  override fun onConfigure(db: SQLiteDatabase) {
    db.setForeignKeyConstraintsEnabled(true)
    // Each commit reaches the disk, so that an empty battery costs no fixes either.
    db.execSQL("PRAGMA synchronous = FULL")
  }

  override fun onCreate(db: SQLiteDatabase) = onUpgrade(db, 0, migrations.size)

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
    migrations.subList(oldVersion, newVersion).flatten().forEach(db::execSQL)
  }

  /** Fails when a recording is unfinished. */
  fun start(now: Long) = write { db ->
    db.execSQL("INSERT INTO recording (started_at) VALUES (?)", arrayOf(now))
    beginSegment(db, lastId(db), Cause.START, now)
  }

  /** A new segment of the unfinished recording. */
  fun continueRecording(cause: Cause, now: Long) = write { db ->
    beginSegment(db, checkNotNull(unfinished()) { "no unfinished recording" }.id, cause, now)
  }

  fun pause(now: Long) = write { db -> endSegment(db, now) }

  /**
   * Finishes the recording. One that was cut off ends with its last fix, not
   * now, and one without a single fix is removed. Returns its id if it is kept.
   */
  fun finish(now: Long, cutOff: Boolean): Long? = write { db ->
    val recording = checkNotNull(unfinished()) { "no unfinished recording" }
    val last = longOrNull(
      db,
      "SELECT max(time) FROM fix WHERE segment_id IN (SELECT id FROM segment WHERE recording_id = ?)",
      recording.id,
    )
    if (last == null) {
      db.execSQL("DELETE FROM recording WHERE id = ?", arrayOf(recording.id))
      return@write null
    }
    if (!cutOff) endSegment(db, now)
    db.execSQL(
      "UPDATE recording SET ended_at = ? WHERE id = ?",
      arrayOf(if (cutOff) last else now, recording.id),
    )
    recording.id
  }

  /** Commits one fix, unless the segment has ended in the meantime. */
  fun add(segment: Long, fix: Fix) {
    writableDatabase.execSQL(
      """INSERT INTO fix
        (segment_id, time, lat, lon, accuracy, altitude, altitude_accuracy, speed, speed_accuracy)
        SELECT id, ?, ?, ?, ?, ?, ?, ?, ? FROM segment WHERE id = ? AND ended_at IS NULL""",
      arrayOf<Any?>(
        fix.time, fix.lat, fix.lon, fix.accuracy, fix.altitude, fix.altitudeAccuracy,
        fix.speed, fix.speedAccuracy, segment,
      ),
    )
  }

  /**
   * Adds finished recordings, all of them or none, also when the process is
   * killed. The fixes of a running recording wait for the commit, on the thread
   * of the recorder, and are stored after it. Returns the new ids in order.
   */
  fun import(recordings: List<NewRecording>): List<Long> = write { db ->
    db.compileStatement(
      "INSERT INTO fix (segment_id, time, lat, lon, altitude) VALUES (?, ?, ?, ?, ?)",
    ).use { insert ->
      recordings.map { recording ->
        db.execSQL(
          "INSERT INTO recording (started_at, ended_at) VALUES (?, ?)",
          arrayOf(recording.startedAt, recording.endedAt),
        )
        val id = lastId(db)
        recording.segments.forEach { segment ->
          beginSegment(db, id, Cause.IMPORT, segment.startedAt)
          val segmentId = checkNotNull(longOrNull(db, "SELECT max(id) FROM segment"))
          db.execSQL("UPDATE segment SET ended_at = ? WHERE id = ?", arrayOf(segment.endedAt, segmentId))
          segment.fixes.forEach { insert.run(segmentId, it) }
        }
        id
      }
    }
  }

  private fun SQLiteStatement.run(segment: Long, fix: Fix) {
    bindLong(1, segment)
    bindLong(2, fix.time)
    bindDouble(3, fix.lat)
    bindDouble(4, fix.lon)
    if (fix.altitude == null) bindNull(5) else bindDouble(5, fix.altitude)
    executeInsert()
  }

  fun unfinished(): Recording? = recording("ended_at IS NULL")

  fun find(id: Long): Recording? = recording("id = ?", id)

  fun ids(): Set<Long> =
    writableDatabase.rawQuery("SELECT id FROM recording", null).map { it.getLong(0) }.toSet()

  /** The finished recordings, newest first. Reads no fixes. */
  fun finished(): List<FinishedRecording> = writableDatabase.rawQuery(
    """SELECT id, started_at, ended_at, summary_version, distance, duration FROM recording
      WHERE ended_at IS NOT NULL ORDER BY started_at DESC, id DESC""",
    null,
  ).map {
    FinishedRecording(
      it.getLong(0),
      it.getLong(1),
      it.getLong(2),
      if (it.isNull(3)) null else Summary(it.getString(3), it.getDouble(4), it.getLong(5)),
    )
  }

  /** Does nothing for a recording that has been removed in the meantime or is unfinished. */
  fun saveSummary(recording: Long, summary: Summary) = writableDatabase.execSQL(
    """UPDATE recording SET summary_version = ?, distance = ?, duration = ?
      WHERE id = ? AND ended_at IS NOT NULL""",
    arrayOf<Any>(summary.version, summary.distance, summary.duration, recording),
  )

  /** Removes a recording with its segments and fixes. Fails when it is unfinished. */
  fun remove(recording: Long) = write { db ->
    check(unfinished()?.id != recording) { "the recording is unfinished" }
    db.execSQL("DELETE FROM recording WHERE id = ?", arrayOf(recording))
  }

  /** The fixes of a recording in the order they came, after the fix with id [after]. */
  fun fixes(recording: Long, after: Long, limit: Int): List<StoredFix> = writableDatabase.rawQuery(
    """SELECT fix.id, segment_id, time, lat, lon, accuracy, altitude, altitude_accuracy, speed, speed_accuracy
      FROM fix JOIN segment ON segment.id = segment_id
      WHERE recording_id = ? AND fix.id > ? ORDER BY fix.id LIMIT ?""",
    arrayOf("$recording", "$after", "$limit"),
  ).map {
    StoredFix(
      it.getLong(0),
      it.getLong(1),
      Fix(
        it.getLong(2), it.getDouble(3), it.getDouble(4), it.doubleOrNull(5), it.doubleOrNull(6),
        it.doubleOrNull(7), it.doubleOrNull(8), it.doubleOrNull(9),
      ),
    )
  }

  private fun recording(condition: String, vararg args: Long): Recording? = writableDatabase.rawQuery(
    "SELECT id, started_at, ended_at FROM recording WHERE $condition",
    args.map { "$it" }.toTypedArray(),
  ).map { Recording(it.getLong(0), it.getLong(1), it.longOrNull(2), segments(it.getLong(0))) }
    .firstOrNull()

  private fun segments(recording: Long): List<Segment> = writableDatabase.rawQuery(
    "SELECT id, cause, started_at, ended_at FROM segment WHERE recording_id = ? ORDER BY id",
    arrayOf("$recording"),
  ).map {
    Segment(it.getLong(0), Cause.valueOf(it.getString(1)), it.getLong(2), it.longOrNull(3))
  }

  private fun beginSegment(db: SQLiteDatabase, recording: Long, cause: Cause, now: Long) {
    db.execSQL(
      "INSERT INTO segment (recording_id, cause, started_at) VALUES (?, ?, ?)",
      arrayOf<Any>(recording, cause.name, now),
    )
  }

  /** Ends the last segment of the unfinished recording if it is running. */
  private fun endSegment(db: SQLiteDatabase, now: Long) {
    db.execSQL(
      """UPDATE segment SET ended_at = ? WHERE ended_at IS NULL AND id =
        (SELECT max(id) FROM segment WHERE recording_id = (SELECT id FROM recording WHERE ended_at IS NULL))""",
      arrayOf(now),
    )
  }

  companion object {
    @Volatile private var instance: RecordingStore? = null

    /** The one store of this process, in the directory that Android never backs up or transfers. */
    fun of(context: Context): RecordingStore = instance ?: synchronized(this) {
      instance ?: RecordingStore(
        context.applicationContext,
        File(context.noBackupFilesDir, "recordings.db").path,
      ).also { instance = it }
    }
  }
}

/** One transaction: all of the block, or nothing. */
internal fun <T> SQLiteOpenHelper.write(block: (SQLiteDatabase) -> T): T {
  val db = writableDatabase
  db.beginTransaction()
  try {
    return block(db).also { db.setTransactionSuccessful() }
  } finally {
    db.endTransaction()
  }
}

private fun lastId(db: SQLiteDatabase): Long =
  checkNotNull(longOrNull(db, "SELECT max(id) FROM recording"))

private fun longOrNull(db: SQLiteDatabase, sql: String, vararg args: Long): Long? =
  db.rawQuery(sql, args.map { "$it" }.toTypedArray()).map { it.longOrNull(0) }.first()

internal fun <T> Cursor.map(row: (Cursor) -> T): List<T> = use {
  buildList { while (it.moveToNext()) add(row(it)) }
}

private fun Cursor.longOrNull(column: Int) = if (isNull(column)) null else getLong(column)

private fun Cursor.doubleOrNull(column: Int) = if (isNull(column)) null else getDouble(column)
