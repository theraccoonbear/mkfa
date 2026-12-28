package io.github.theraccoonbear.mkfa.recorder

import android.content.Context
import android.database.Cursor
import android.database.DatabaseErrorHandler
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteDatabaseCorruptException
import android.database.sqlite.SQLiteOpenHelper
import android.database.sqlite.SQLiteStatement
import android.os.SystemClock
import java.io.File
import java.util.concurrent.locks.ReentrantReadWriteLock
import kotlin.concurrent.read
import kotlin.concurrent.write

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

/** Android's own handler deletes the file. This one leaves it, for the store. */
private val LEAVE_IT = DatabaseErrorHandler { }

/**
 * The recordings on this device. A damaged file is never deleted: it is put aside, and a new one
 * is begun (ADR-1173). Values reach SQLite only as bound arguments of
 * execSQL: SQLiteDatabase.insert() would write them to the log when it fails.
 */
class RecordingStore(
  context: Context,
  path: String,
  private val migrations: List<List<String>> = MIGRATIONS,
  /** Whether a segment is being recorded, which then goes on in a new file. */
  private val isRecording: () -> Boolean = { false },
  /** How long a new file is used at least, in ms: a broken memory would fill up with files. */
  private val patience: Long = 60_000,
  /** Fixes that wait in memory while they cannot be stored: more than five hours. */
  private val maxWaiting: Int = 20_000,
  move: (File, File) -> Boolean = File::renameTo,
) : SQLiteOpenHelper(context, path, null, migrations.size, LEAVE_IT) {
  private val files = DamagedFiles(context.getDatabasePath(path), move)

  /** Shared by all who use the database; exclusive while its file is exchanged. */
  private val lock = ReentrantReadWriteLock()
  @Volatile private var exchanged = 0
  private var exchangedAt: Long? = null

  /** The recording and its segment in a new file that go on for those which were running. */
  @Volatile private var successor: Pair<Long, Long>? = null

  /** Whether this process has begun a new file in the place of a damaged one. */
  @Volatile var isRenewed = false
    private set

  /** How many damaged files are kept. */
  val damaged: Int get() = files.count()

  private val waiting = ArrayDeque<Pair<Long, Fix>>()

  /** Fixes that had no room in [waiting]. */
  private var dropped = 0

  init {
    setWriteAheadLoggingEnabled(true)
  }

  override fun onConfigure(db: SQLiteDatabase) {
    db.setForeignKeyConstraintsEnabled(true)
    // Each commit reaches the disk, so that an empty battery costs no fixes either.
    db.execSQL("PRAGMA synchronous = FULL")
  }

  override fun onCreate(db: SQLiteDatabase) {
    onUpgrade(db, 0, migrations.size)
    if (files.count() == 0) return
    // No id of a kept file comes again: others remember them.
    val now = System.currentTimeMillis()
    listOf("recording", "segment", "fix").forEach {
      db.execSQL("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)", arrayOf<Any>(it, now))
    }
    if (isRecording()) {
      begin(db, now)
      successor = lastId(db) to checkNotNull(longOrNull(db, "SELECT max(id) FROM segment"))
    }
    isRenewed = true
  }

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
    migrations.subList(oldVersion, newVersion).flatten().forEach(db::execSQL)
  }

  /**
   * Every access goes through here. Damage is tried again with a new connection, in case it was
   * only read wrongly. Then the file is put aside, and the access is made to a new one. When it
   * cannot be put aside, everything stays as it is and the error is thrown.
   */
  private fun <T> access(block: (SQLiteDatabase) -> T): T {
    // Part of another access, which deals with the damage.
    if (lock.readHoldCount > 0) return block(writableDatabase)
    val before = exchanged
    if (files.isTornApart()) exchange(before, null)
    try {
      return lock.read { block(writableDatabase) }
    } catch (e: RuntimeException) {
      if (!isDamage(e)) throw e
    }
    lock.write { if (exchanged == before) close() }
    try {
      return lock.read { block(writableDatabase) }
    } catch (e: RuntimeException) {
      if (!isDamage(e)) throw e
      exchange(before, e)
    }
    return lock.read { block(writableDatabase) }
  }

  /** Puts the file aside, unless another thread has done it since [before]. */
  private fun exchange(before: Int, damage: RuntimeException?) {
    lock.write {
      if (exchanged != before) return
      close()
      val now = SystemClock.elapsedRealtime()
      val isTooSoon = damage != null && exchangedAt?.let { now - it < patience } == true
      if (isTooSoon || !files.keep()) {
        throw damage ?: SQLiteDatabaseCorruptException("a log without its database")
      }
      exchanged++
      exchangedAt = now
    }
  }

  private fun isDamage(error: Throwable) =
    generateSequence(error) { it.cause }.any { it is SQLiteDatabaseCorruptException }

  /** Fails when a recording is unfinished. */
  fun start(now: Long) = write { db -> begin(db, now) }

  private fun begin(db: SQLiteDatabase, now: Long) {
    db.execSQL("INSERT INTO recording (started_at) VALUES (?)", arrayOf(now))
    beginSegment(db, lastId(db), Cause.START, now)
  }

  /** A new segment of the unfinished recording. */
  fun continueRecording(cause: Cause, now: Long) = write { db ->
    beginSegment(db, checkNotNull(unfinished()) { "no unfinished recording" }.id, cause, now)
  }

  fun pause(now: Long) {
    storeWaiting()
    write { db -> endSegment(db, now) }
  }

  /**
   * Finishes the recording. One that was cut off ends with its last fix, not
   * now, and one without a single fix is removed. Returns its id if it is kept.
   */
  fun finish(now: Long, cutOff: Boolean): Long? {
    storeWaiting()
    return write { db -> finish(db, now, cutOff) }
  }

  private fun finish(db: SQLiteDatabase, now: Long, cutOff: Boolean): Long? {
    val recording = checkNotNull(unfinished()) { "no unfinished recording" }
    val last = longOrNull(
      db,
      "SELECT max(time) FROM fix WHERE segment_id IN (SELECT id FROM segment WHERE recording_id = ?)",
      recording.id,
    )
    if (last == null) {
      db.execSQL("DELETE FROM recording WHERE id = ?", arrayOf(recording.id))
      return null
    }
    if (!cutOff) endSegment(db, now)
    db.execSQL(
      "UPDATE recording SET ended_at = ? WHERE id = ?",
      arrayOf(if (cutOff) last else now, recording.id),
    )
    return recording.id
  }

  /**
   * Commits one fix, unless the segment has ended in the meantime. One that cannot be stored
   * waits in memory, and is stored before the next. When there are too many, the oldest is given
   * up. Returns how many were given up since the last time that storing worked.
   */
  fun add(segment: Long, fix: Fix): Int = synchronized(waiting) {
    if (waiting.size == maxWaiting) {
      waiting.removeFirst()
      dropped++
    }
    waiting.add(segment to fix)
    storeWaiting()
  }

  private fun storeWaiting(): Int = synchronized(waiting) {
    if (waiting.isEmpty()) return 0
    write { db -> waiting.forEach { (segment, fix) -> insert(db, segment, fix) } }
    waiting.clear()
    dropped.also { dropped = 0 }
  }

  private fun insert(db: SQLiteDatabase, segment: Long, fix: Fix) {
    // OR IGNORE: one that breaks a rule of the table must not hold up all others.
    db.execSQL(
      """INSERT OR IGNORE INTO fix
        (segment_id, time, lat, lon, accuracy, altitude, altitude_accuracy, speed, speed_accuracy)
        SELECT id, ?, ?, ?, ?, ?, ?, ?, ? FROM segment WHERE id = ? AND ended_at IS NULL""",
      arrayOf<Any?>(
        fix.time, fix.lat, fix.lon, fix.accuracy, fix.altitude, fix.altitudeAccuracy,
        fix.speed, fix.speedAccuracy, current(db, segment),
      ),
    )
  }

  /** The segment itself, or the one that goes on for it in a new file. */
  fun current(segment: Long): Long = access { db -> current(db, segment) }

  /**
   * The same for a recording with its segment. Reads nothing, so that it works whatever the state
   * of the database is: the ids of a new file are higher than those before.
   */
  fun current(recording: Long, segment: Long): Pair<Long, Long> =
    successor?.takeIf { segment < it.second } ?: (recording to segment)

  private fun current(db: SQLiteDatabase, segment: Long): Long {
    val (_, next) = successor ?: return segment
    return if (longOrNull(db, "SELECT max(id) FROM segment WHERE id = ?", segment) == null) next else segment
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

  /**
   * All recordings that there are, for whoever removes what belongs to none. Fails while a
   * damaged file is kept: which ones it holds is not known.
   */
  fun ids(): Set<Long> {
    val ids = access { db ->
      db.rawQuery("SELECT id FROM recording", null).map { it.getLong(0) }.toSet()
    }
    // Afterwards, since the damage may only have shown now.
    check(damaged == 0) { "a damaged file is kept" }
    return ids
  }

  /** The finished recordings, newest first. Reads no fixes. */
  fun finished(): List<FinishedRecording> = access { db ->
    db.rawQuery(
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
  }

  /** Does nothing for a recording that has been removed in the meantime or is unfinished. */
  fun saveSummary(recording: Long, summary: Summary) = access { db ->
    db.execSQL(
      """UPDATE recording SET summary_version = ?, distance = ?, duration = ?
        WHERE id = ? AND ended_at IS NOT NULL""",
      arrayOf<Any>(summary.version, summary.distance, summary.duration, recording),
    )
  }

  /** Removes a recording with its segments and fixes. Fails when it is unfinished. */
  fun remove(recording: Long) = write { db ->
    check(unfinished()?.id != recording) { "the recording is unfinished" }
    db.execSQL("DELETE FROM recording WHERE id = ?", arrayOf(recording))
  }

  /** The fixes of a recording in the order they came, after the fix with id [after]. */
  fun fixes(recording: Long, after: Long, limit: Int): List<StoredFix> = access { db ->
    db.rawQuery(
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
  }

  private fun recording(condition: String, vararg args: Long): Recording? = access { db ->
    db.rawQuery(
      "SELECT id, started_at, ended_at FROM recording WHERE $condition",
      args.map { "$it" }.toTypedArray(),
    ).map { Recording(it.getLong(0), it.getLong(1), it.longOrNull(2), segments(db, it.getLong(0))) }
      .firstOrNull()
  }

  private fun segments(db: SQLiteDatabase, recording: Long): List<Segment> = db.rawQuery(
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

  private fun <T> write(block: (SQLiteDatabase) -> T): T = access { db -> db.transact(block) }

  companion object {
    @Volatile private var instance: RecordingStore? = null

    /** The one store of this process, in the directory that Android never backs up or transfers. */
    fun of(context: Context): RecordingStore = instance ?: synchronized(this) {
      instance ?: RecordingStore(
        context.applicationContext,
        File(context.noBackupFilesDir, "recordings.db").path,
        isRecording = { RecorderService.active },
      ).also { instance = it }
    }
  }
}

/** One transaction: all of the block, or nothing. */
internal fun <T> SQLiteOpenHelper.write(block: (SQLiteDatabase) -> T): T = writableDatabase.transact(block)

private fun <T> SQLiteDatabase.transact(block: (SQLiteDatabase) -> T): T {
  beginTransaction()
  val result = try {
    block(this).also { setTransactionSuccessful() }
  } catch (e: Throwable) {
    // SQLite may have ended it itself. The first error is the one that tells what is wrong.
    runCatching { endTransaction() }.onFailure(e::addSuppressed)
    throw e
  }
  endTransaction()
  return result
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
