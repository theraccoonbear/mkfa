package io.github.theraccoonbear.mkfa.recorder

import android.database.DatabaseErrorHandler
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteDatabaseCorruptException
import android.database.sqlite.SQLiteException
import android.database.sqlite.SQLiteFullException
import android.database.sqlite.SQLiteOpenHelper
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.RandomAccessFile

/** What becomes of a damaged database (ADR-1173). The positions are a public landmark, Devil's Lake. */
@RunWith(AndroidJUnit4::class)
class DamageTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private val directory = File(context.filesDir, "damage")
  private val database = File(directory, "recordings.db")
  private lateinit var store: RecordingStore

  private fun fix(time: Long) = Fix(time, 43.418, -89.745, 4.5, 290.25, 2.5, 1.5, 0.25)

  private fun open(
    isRecording: Boolean = false,
    patience: Long = 60_000,
    maxWaiting: Int = 20_000,
    move: (File, File) -> Boolean = File::renameTo,
  ) = RecordingStore(context, database.path, MIGRATIONS, { isRecording }, patience, maxWaiting, move)
    .also { store = it }

  private fun RecordingStore.running() = unfinished()!!.segments.last().id

  private fun kept(number: Int, suffix: String = "") =
    File(directory, "recordings-damaged-$number.db$suffix")

  /** A file with a finished recording of 3000 fixes and a running one. Returns the running segment. */
  private fun recorded(): Long {
    open()
    store.start(1000)
    store.add(store.running(), fix(1500))
    store.finish(2000, cutOff = false)
    val fixes = (0L until 3000L).asSequence().map { fix(10_000 + it) }
    store.import(listOf(NewRecording(10_000, 20_000, listOf(NewSegment(10_000, 20_000, fixes)))))
    store.start(30_000)
    val segment = store.running()
    store.add(segment, fix(30_001))
    store.close()
    // Everything is in the one file now.
    assertEquals(0L, File(database.path + "-wal").length())
    return segment
  }

  private fun overwrite(offset: Long, length: Int) = RandomAccessFile(database, "rw").use {
    it.seek(offset)
    it.write(ByteArray(length) { 0x5a })
  }

  /** The file is no database any more. */
  private fun damageHeader() = overwrite(0, 100)

  /** The file opens, but no fix can be read or added. */
  private fun damageFixes() {
    val (page, size) = SQLiteDatabase.openDatabase(database.path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
      listOf("SELECT rootpage FROM sqlite_master WHERE name = 'fix'", "PRAGMA page_size").map { sql ->
        db.rawQuery(sql, null).use {
          it.moveToFirst()
          it.getLong(0)
        }
      }
    }
    overwrite((page - 1) * size, size.toInt())
  }

  @Before
  fun create() {
    directory.deleteRecursively()
    directory.mkdirs()
  }

  @After
  fun close() {
    store.close()
    directory.deleteRecursively()
  }

  /** The reason for all of this: what a helper without a handler of its own does. */
  private fun platform() = object : SQLiteOpenHelper(context, database.path, null, MIGRATIONS.size) {
    override fun onCreate(db: SQLiteDatabase) = Unit
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int): Unit = error("not older")
  }

  @Test
  fun androidItselfDeletesAFileItCannotOpen() {
    recorded()
    val size = database.length()
    damageHeader()
    platform().use { helper ->
      // No error: an empty database is in its place.
      helper.writableDatabase.rawQuery("SELECT name FROM sqlite_master WHERE name = 'recording'", null)
        .use { assertEquals(0, it.count) }
    }
    assertTrue(database.length() < size)
    assertEquals(0, open().damaged)
  }

  @Test
  fun androidItselfDeletesAFileWithADamagedPageWhenItIsRead() {
    recorded()
    damageFixes()
    platform().use { helper ->
      val db = helper.writableDatabase
      assertThrows(SQLiteDatabaseCorruptException::class.java) {
        db.rawQuery("SELECT * FROM fix", null).use { it.count }
      }
    }
    assertFalse(database.exists())
    assertEquals(0, open().damaged)
  }

  @Test
  fun aFileThatCannotBeOpenedIsKeptAsItIs() {
    recorded()
    damageHeader()
    val bytes = database.readBytes()
    open()
    assertEquals(emptyList<FinishedRecording>(), store.finished())
    assertNull(store.unfinished())
    assertEquals(1, store.damaged)
    assertArrayEquals(bytes, kept(1).readBytes())
    store.start(50_000)
    store.add(store.running(), fix(50_001))
    val id = store.finish(50_002, cutOff = false)!!
    assertEquals(listOf(fix(50_001)), store.fixes(id, 0, 10).map { it.fix })
    store.close()
    // It stays so after the next start of the app.
    open()
    assertEquals(listOf(id), store.finished().map { it.id })
    assertEquals(1, store.damaged)
    assertArrayEquals(bytes, kept(1).readBytes())
  }

  @Test
  fun aRunningRecordingGoesOnInTheNewFile() {
    val segment = recorded()
    damageFixes()
    val bytes = database.readBytes()
    open(isRecording = true)
    store.add(segment, fix(30_002))
    store.add(segment, fix(30_003))
    val goesOn = store.unfinished()!!
    assertEquals(listOf(Cause.START), goesOn.segments.map { it.cause })
    // Nothing that remembers an id can mean the wrong recording.
    assertTrue(goesOn.id > 3 && goesOn.segments.single().id > segment)
    assertEquals(goesOn.segments.single().id, store.current(segment))
    assertEquals(listOf(30_002L, 30_003L), store.fixes(goesOn.id, 0, 10).map { it.fix.time })
    store.pause(30_004)
    store.add(segment, fix(30_005))
    assertEquals(goesOn.id, store.finish(30_006, cutOff = false))
    assertEquals(2, store.fixes(goesOn.id, 0, 10).size)

    assertEquals(bytes.size.toLong(), kept(1).length())
    // The parts that are not damaged can still be read from the kept file.
    SQLiteDatabase.openDatabase(
      kept(1).path, null, SQLiteDatabase.OPEN_READONLY, DatabaseErrorHandler { },
    ).use { db ->
      db.rawQuery("SELECT id FROM recording", null).use { assertEquals(3, it.count) }
      db.rawQuery("SELECT id FROM segment", null).use { assertEquals(3, it.count) }
    }
  }

  @Test
  fun damageAgainKeepsBothFiles() {
    recorded()
    damageHeader()
    val first = database.readBytes()
    open(patience = 0)
    store.start(50_000)
    store.close()
    damageHeader()
    val second = database.readBytes()
    assertNull(store.unfinished())
    assertEquals(2, store.damaged)
    assertArrayEquals(first, kept(1).readBytes())
    assertArrayEquals(second, kept(2).readBytes())
  }

  @Test
  fun aNewFileIsNotGivenUpAtOnceAndFixesWait() {
    recorded()
    damageHeader()
    open(isRecording = true)
    val segment = store.running()
    store.close()
    val whole = database.readBytes()
    damageHeader()
    assertThrows(SQLiteException::class.java) { store.add(segment, fix(1)) }
    assertThrows(SQLiteException::class.java) { store.add(segment, fix(2)) }
    assertEquals(1, store.damaged)
    database.writeBytes(whole)
    store.add(segment, fix(3))
    val times = store.fixes(store.unfinished()!!.id, 0, 10).map { it.fix.time }
    assertEquals(listOf(1L, 2L, 3L), times)
  }

  @Test
  fun aFileThatCannotBeMovedStaysAndFixesWait() {
    val segment = recorded()
    damageHeader()
    val bytes = database.readBytes()
    var works = false
    open(isRecording = true, move = { from, to -> works && from.renameTo(to) })
    assertThrows(SQLiteException::class.java) { store.add(segment, fix(1)) }
    assertThrows(SQLiteException::class.java) { store.pause(2) }
    assertArrayEquals(bytes, database.readBytes())
    assertEquals(0, store.damaged)
    works = true
    store.add(segment, fix(3))
    assertArrayEquals(bytes, kept(1).readBytes())
    val times = store.fixes(store.unfinished()!!.id, 0, 10).map { it.fix.time }
    assertEquals(listOf(1L, 3L), times)
  }

  /** As when the process ends between the two moves. SQLite would delete a log without its database. */
  @Test
  fun aMoveThatWasBrokenOffIsFinishedFirst() {
    recorded()
    val log = ByteArray(5000) { it.toByte() }
    database.renameTo(kept(1))
    File(database.path + "-wal").writeBytes(log)
    open(move = { _, _ -> false })
    assertThrows(SQLiteException::class.java) { store.unfinished() }
    assertFalse(database.exists())
    assertArrayEquals(log, File(database.path + "-wal").readBytes())
    open()
    assertNull(store.unfinished())
    assertArrayEquals(log, kept(1, "-wal").readBytes())
    assertEquals(1, store.damaged)
  }

  @Test
  fun aKeptFileIsNeverWrittenOver() {
    recorded()
    damageHeader()
    kept(1, "-wal").writeText("a")
    kept(7).writeText("b")
    open()
    assertNull(store.unfinished())
    assertEquals(listOf("a", "b"), listOf(kept(1, "-wal"), kept(7)).map { it.readText() })
    assertTrue(kept(8).length() > 1)
  }

  @Test
  fun fixesWaitWhileTheStorageIsFull() {
    open()
    store.start(0)
    val segment = store.running()
    fun limit(pages: Int) = store.writableDatabase.run {
      beginTransaction()
      try {
        rawQuery("PRAGMA max_page_count = $pages", null).use { it.moveToFirst() }
      } finally {
        endTransaction()
      }
    }
    // Not less than there are: https://www.sqlite.org/pragma.html#pragma_max_page_count
    limit(1)
    var time = 0L
    val full = generateSequence { runCatching { store.add(segment, fix(++time)) }.exceptionOrNull() ?: Unit }
      .take(10_000).firstOrNull { it is Throwable }
    assertTrue("$full", full is SQLiteFullException)
    assertThrows(SQLiteFullException::class.java) { store.add(segment, fix(++time)) }
    assertEquals(0, store.damaged)
    limit(1_000_000)
    store.pause(time)
    val stored = store.fixes(store.unfinished()!!.id, 0, 20_000).map { it.fix.time }
    assertEquals((1..time).toList(), stored)
  }

  @Test
  fun whenTooManyFixesWaitTheOldestAreGivenUpAndCounted() {
    val segment = recorded()
    damageHeader()
    var works = false
    open(isRecording = true, maxWaiting = 3, move = { from, to -> works && from.renameTo(to) })
    (1L..4L).forEach { assertThrows(SQLiteException::class.java) { store.add(segment, fix(it)) } }
    works = true
    assertEquals(2, store.add(segment, fix(5)))
    assertEquals(0, store.add(segment, fix(6)))
    val times = store.fixes(store.unfinished()!!.id, 0, 10).map { it.fix.time }
    assertEquals(listOf(3L, 4L, 5L, 6L), times)
  }

  /** Waits for the thread of the events. */
  private fun EventStore.await(recording: Long, kind: EventKind) {
    val until = SystemClock.uptimeMillis() + 10_000
    while (of(recording).orEmpty().none { it.kind == kind.key }) {
      assertTrue("no ${kind.key} in ${of(recording)}", SystemClock.uptimeMillis() < until)
      Thread.sleep(50)
    }
  }

  @Test
  fun eventsGoOnWithTheRecordingAndThoseBeforeStay() {
    val segment = recorded()
    open(isRecording = true)
    val before = store.unfinished()!!
    EventStore(context, File(directory, "events.db").path).use { events ->
      // Of a recording in the file that will be damaged.
      events.add(Event(2, 2, 15_000, EventKind.LOCATION_OFF))
      val log = EventLog(context, before, store, events)
      try {
        log.begin()
        // Written after the events of recordings that are gone have been removed.
        events.await(before.id, EventKind.POWER)
        store.close()
        damageHeader()
        store.add(segment, fix(30_002))
        val after = store.unfinished()!!
        assertEquals(after.id to after.segments.single().id, store.current(before.id, segment))
        assertEquals(after.id to after.segments.single().id, store.current(after.id, after.segments.single().id))
        log.location(on = false)
        events.await(after.id, EventKind.LOCATION_OFF)
        assertEquals(
          listOf(after.segments.single().id),
          events.of(after.id)!!.map { it.segment }.distinct(),
        )
        assertTrue(events.of(before.id)!!.all { it.segment == segment && it.kind != "locationOff" })

        // Nobody knows which recordings the kept file has.
        assertThrows(IllegalStateException::class.java) { store.ids() }
        events.prune(store::ids)
        assertEquals(1, events.of(2)?.size)
        assertNotNull(events.of(before.id))
        // One that the user deletes still takes its events along.
        events.remove(after.id)
        assertNull(events.of(after.id))
        assertNotNull(events.of(before.id))
      } finally {
        log.end()
      }
    }
  }

  /** The damage shows only when the recordings are asked for. */
  @Test
  fun eventsStayWhenTheDamageIsFoundWhileCleaningUp() {
    recorded()
    damageHeader()
    open()
    EventStore(context, File(directory, "events.db").path).use { events ->
      events.add(Event(2, 2, 15_000, EventKind.LOCATION_OFF))
      events.prune(store::ids)
      assertEquals(1, store.damaged)
      assertEquals(1, events.of(2)?.size)
    }
  }

  @Test
  fun damagedEventsDoNotTouchTheRecordings() {
    val segment = recorded()
    open()
    val file = File(directory, "events.db")
    val event = Event(3, segment, 30_001, EventKind.LOCATION_OFF)
    EventStore(context, file.path).use { it.add(event) }
    file.writeBytes(ByteArray(8192) { 0x5a })
    EventStore(context, file.path).use { events ->
      // A new file, as ADR-1173 decides.
      events.add(event.copy(time = 30_002))
      assertEquals(listOf(30_002L), events.of(3)?.map { it.time })
    }
    store.add(segment, fix(30_003))
    assertEquals(listOf(30_001L, 30_003L), store.fixes(3, 0, 10).map { it.fix.time })
    assertEquals(3, store.ids().size)
    assertEquals(0, store.damaged)
  }

  @Test
  fun anOlderBuildOpensTheNewFile() {
    recorded()
    val schema = "SELECT type, name, sql FROM sqlite_master ORDER BY name"
    fun rows(db: SQLiteDatabase) = db.rawQuery(schema, null).use {
      buildList { while (it.moveToNext()) add(listOf(it.getString(0), it.getString(1), it.getString(2))) }
    }
    val before = rows(store.writableDatabase)
    store.close()
    damageHeader()
    open()
    store.start(50_000)
    store.close()
    // Android's helper refuses a newer version, and this one an older.
    platform().use { older ->
      assertEquals(2, older.writableDatabase.version)
      assertEquals(before, rows(older.writableDatabase))
      older.writableDatabase.rawQuery("SELECT id FROM recording", null).use { assertEquals(1, it.count) }
    }
    assertNotNull(store.unfinished())
  }
}
