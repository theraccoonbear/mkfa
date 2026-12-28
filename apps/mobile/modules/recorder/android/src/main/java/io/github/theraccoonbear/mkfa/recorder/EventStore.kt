package io.github.theraccoonbear.mkfa.recorder

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONObject
import java.io.File

/** The most that is kept of one recording, the note that the limit was reached included. */
const val MAX_EVENTS = 2000

/**
 * The events of the recordings, in a file of its own (ADR-1159): the one with the recordings
 * stays as it is, an older version of the app still opens it, and writing here never holds up
 * a fix. Only [of], which reads, can fail. When this file is damaged, Android deletes it and a new
 * one begins (ADR-1173).
 */
class EventStore(context: Context, path: String) : SQLiteOpenHelper(context, path, null, 1) {
  /** What could not be written yet. */
  private val pending = mutableListOf<Array<Any>>()

  init {
    setWriteAheadLoggingEnabled(true)
  }

  override fun onConfigure(db: SQLiteDatabase) {
    // An empty battery may cost the last events, for no wait for the disk at each of them.
    db.execSQL("PRAGMA synchronous = NORMAL")
  }

  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL(
      """CREATE TABLE event (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recording_id INTEGER NOT NULL,
        segment_id INTEGER NOT NULL,
        time INTEGER NOT NULL,
        kind TEXT NOT NULL,
        value TEXT NOT NULL
      )""",
    )
    db.execSQL("CREATE INDEX event_by_recording ON event (recording_id)")
  }

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

  /** Writes the event, or keeps it in memory until storage works again. */
  @Synchronized
  fun add(event: Event) {
    if (pending.size < MAX_EVENTS) {
      pending.add(
        arrayOf(
          event.recording, event.segment, event.time, event.kind.key, json(event.value).toString(),
        ),
      )
    }
    flush()
  }

  @Synchronized
  fun flush() {
    if (pending.isEmpty()) return
    attempt {
      write { db -> pending.forEach { insert(db, it) } }
      pending.clear()
    }
  }

  private fun insert(db: SQLiteDatabase, row: Array<Any>) {
    val count = db.rawQuery(
      "SELECT count(*) FROM event WHERE recording_id = ?", arrayOf("${row[0]}"),
    ).map { it.getInt(0) }.first()
    if (count >= MAX_EVENTS) return
    db.execSQL(
      "INSERT INTO event (recording_id, segment_id, time, kind, value) VALUES (?, ?, ?, ?, ?)",
      if (count < MAX_EVENTS - 1) row
      else arrayOf<Any>(row[0], row[1], row[2], EventKind.LIMIT.key, "{}"),
    )
  }

  /** In the order they were noted; null when there are none, as before this file existed. */
  fun of(recording: Long): List<StoredEvent>? {
    flush()
    return writableDatabase.rawQuery(
      "SELECT id, segment_id, time, kind, value FROM event WHERE recording_id = ? ORDER BY id",
      arrayOf("$recording"),
    ).map {
      StoredEvent(it.getLong(0), it.getLong(1), it.getLong(2), it.getString(3), it.getString(4))
    }.ifEmpty { null }
  }

  /** Removes the events of a recording that is removed. */
  @Synchronized
  fun remove(recording: Long) {
    pending.removeAll { it[0] == recording }
    attempt {
      write { db -> db.execSQL("DELETE FROM event WHERE recording_id = ?", arrayOf(recording)) }
    }
  }

  /**
   * Removes the events of recordings that are gone, also of those that an older version of the
   * app has removed. [recordings] is asked after the lock is taken, or the events of one that
   * begins at this moment would go too. Ids are never used again.
   */
  fun prune(recordings: () -> Set<Long>) {
    attempt {
      write { db ->
        val there = recordings()
        db.rawQuery("SELECT DISTINCT recording_id FROM event", null).map { it.getLong(0) }
          .filter { it !in there }
          .forEach { db.execSQL("DELETE FROM event WHERE recording_id = ?", arrayOf(it)) }
      }
    }
  }

  /** The error is dropped: it is about events, and must not stop a recording. */
  private fun attempt(block: () -> Unit) {
    try {
      block()
    } catch (e: Exception) {
      // What was not written is still in [pending].
    }
  }

  companion object {
    @Volatile private var instance: EventStore? = null

    /** The one of this process, beside the recordings, where Android never backs it up. */
    fun of(context: Context): EventStore = instance ?: synchronized(this) {
      instance ?: EventStore(
        context.applicationContext,
        File(context.noBackupFilesDir, "events.db").path,
      ).also { instance = it }
    }
  }
}

private fun json(value: Map<*, *>): JSONObject = JSONObject().apply {
  for ((key, field) in value) {
    if (field != null) put("$key", if (field is Map<*, *>) json(field) else field)
  }
}
