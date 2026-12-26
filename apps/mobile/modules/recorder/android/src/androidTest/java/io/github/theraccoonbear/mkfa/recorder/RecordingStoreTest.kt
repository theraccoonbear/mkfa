package io.github.theraccoonbear.mkfa.recorder

import android.database.sqlite.SQLiteConstraintException
import android.database.sqlite.SQLiteDatabase
import android.location.Location
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.concurrent.thread

/** Against the SQLite of the device. The positions are a public landmark, Devil's Lake. */
@RunWith(AndroidJUnit4::class)
class RecordingStoreTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private lateinit var store: RecordingStore

  private fun open(migrations: List<List<String>> = MIGRATIONS) =
    RecordingStore(context, "test.db", migrations)

  private fun fix(time: Long) = Fix(time, 43.418, -89.745, 4.5, 290.25, 2.5, 1.5, 0.25)

  private fun running() = store.unfinished()!!.segments.last().id

  @Before
  fun create() {
    context.deleteDatabase("test.db")
    store = open()
  }

  @After
  fun close() = store.close()

  @Test
  fun aFixIsReadBackAsItWasAdded() {
    store.start(1000)
    val bare = Fix(2000, -43.418, 179.999)
    store.add(running(), fix(1500))
    store.add(running(), bare)
    val recording = store.unfinished()!!
    assertEquals(listOf(fix(1500), bare), store.fixes(recording.id, 0, 10).map { it.fix })
  }

  @Test
  fun fixesAreReadInPieces() {
    store.start(0)
    repeat(5) { store.add(running(), fix(it.toLong())) }
    val id = store.unfinished()!!.id
    val first = store.fixes(id, 0, 3)
    assertEquals(listOf(0L, 1L, 2L), first.map { it.fix.time })
    assertEquals(listOf(3L, 4L), store.fixes(id, first.last().id, 3).map { it.fix.time })
  }

  @Test
  fun pauseAndResumeMakeTwoSegments() {
    store.start(0)
    store.pause(100)
    store.continueRecording(Cause.RESUME, 200)
    val segments = store.unfinished()!!.segments
    assertEquals(listOf(Cause.START, Cause.RESUME), segments.map { it.cause })
    assertEquals(listOf(100L, null), segments.map { it.endedAt })
  }

  @Test
  fun aFixAfterThePauseIsNotAdded() {
    store.start(0)
    val segment = running()
    store.add(segment, fix(1))
    store.pause(2)
    store.add(segment, fix(3))
    assertEquals(listOf(1L), store.fixes(store.unfinished()!!.id, 0, 10).map { it.fix.time })
  }

  @Test
  fun onlyOneRecordingCanBeUnfinished() {
    store.start(0)
    assertThrows(SQLiteConstraintException::class.java) { store.start(1) }
    assertEquals(1, store.unfinished()!!.segments.size)
  }

  @Test
  fun finishingEndsTheRunningSegment() {
    store.start(0)
    store.add(running(), fix(50))
    val id = store.finish(100, cutOff = false)
    assertNull(store.unfinished())
    val finished = store.find(id!!)!!
    assertEquals(100L, finished.endedAt)
    assertEquals(100L, finished.segments.single().endedAt)
  }

  @Test
  fun aRecordingThatWasCutOffEndsWithItsLastFix() {
    store.start(0)
    store.add(running(), fix(50))
    val finished = store.find(store.finish(9999, cutOff = true)!!)!!
    assertEquals(50L, finished.endedAt)
    assertNull(finished.segments.single().endedAt)
  }

  @Test
  fun aRecordingWithoutFixesIsDropped() {
    store.start(0)
    store.add(running(), fix(1))
    val kept = store.finish(10, cutOff = false)
    store.start(20)
    assertNull(store.finish(30, cutOff = false))
    assertNull(store.unfinished())
    assertEquals(listOf(kept), store.finished().map { it.id })
  }

  private fun record(startedAt: Long, fixes: Int = 1): Long {
    store.start(startedAt)
    repeat(fixes) { store.add(running(), fix(startedAt + it)) }
    return store.finish(startedAt + 1000, cutOff = false)!!
  }

  private fun count(table: String, db: SQLiteDatabase = store.writableDatabase): Int =
    db.rawQuery("SELECT count(*) FROM $table", null).use {
      it.moveToFirst()
      it.getInt(0)
    }

  @Test
  fun finishedRecordingsAreListedByTheirStartNewestFirst() {
    val ids = listOf(5000L, 90_000L, 20_000L).map(::record)
    store.start(100_000)
    assertEquals(listOf(ids[1], ids[2], ids[0]), store.finished().map { it.id })
    assertEquals(FinishedRecording(ids[1], 90_000, 91_000, null), store.finished().first())
  }

  @Test
  fun aSummaryIsKeptAndReplaced() {
    val id = record(0)
    store.saveSummary(id, Summary("a", 12.5, 1000))
    assertEquals(Summary("a", 12.5, 1000), store.finished().single().summary)
    store.saveSummary(id, Summary("b", 13.25, 1001))
    assertEquals(Summary("b", 13.25, 1001), store.finished().single().summary)
  }

  @Test
  fun aSummaryOfARemovedOrUnfinishedRecordingIsIgnored() {
    val removed = record(0)
    store.remove(removed)
    store.saveSummary(removed, Summary("a", 1.0, 1))
    assertEquals(0, count("recording"))
    store.start(5000)
    store.add(running(), fix(5001))
    store.saveSummary(store.unfinished()!!.id, Summary("a", 1.0, 1))
    store.finish(6000, cutOff = false)
    assertNull(store.finished().single().summary)
  }

  @Test
  fun removingTakesTheFixesOfThatRecordingOnly() {
    val removed = record(0, fixes = 5)
    val kept = record(10_000, fixes = 3)
    store.remove(removed)
    assertNull(store.find(removed))
    assertEquals(listOf(kept), store.finished().map { it.id })
    assertEquals(1, count("segment"))
    assertEquals(3, count("fix"))
    store.remove(removed)
  }

  @Test
  fun anUnfinishedRecordingCannotBeRemoved() {
    store.start(0)
    store.add(running(), fix(1))
    val id = store.unfinished()!!.id
    assertThrows(IllegalStateException::class.java) { store.remove(id) }
    store.pause(2)
    assertThrows(IllegalStateException::class.java) { store.remove(id) }
    assertEquals(1, store.fixes(id, 0, 10).size)
  }

  private fun imported(startedAt: Long, vararg segments: Sequence<Fix>) = NewRecording(
    startedAt,
    startedAt + 1000,
    segments.map { NewSegment(startedAt, startedAt + 1000, it) },
  )

  @Test
  fun anImportIsReadBackAndRemovedLikeARecording() {
    val kept = record(0, fixes = 3)
    val fixes = listOf(Fix(5000, 43.418, -89.745, altitude = 254.75), Fix(4000, -43.418, 179.999))
    val ids = store.import(
      listOf(
        imported(5000, fixes.asSequence(), sequenceOf(Fix(5500, 1.0, 2.0))),
        imported(9000, sequenceOf(Fix(9000, 3.0, 4.0))),
      ),
    )
    assertEquals(listOf(ids[1], ids[0], kept), store.finished().map { it.id })
    assertEquals(FinishedRecording(ids[0], 5000, 6000, null), store.finished()[1])
    val segments = store.find(ids[0])!!.segments
    assertEquals(listOf(Cause.IMPORT, Cause.IMPORT), segments.map { it.cause })
    assertEquals(listOf(6000L, 6000L), segments.map { it.endedAt })
    val stored = store.fixes(ids[0], 0, 10)
    assertEquals(fixes + Fix(5500, 1.0, 2.0), stored.map { it.fix })
    assertEquals(listOf(0, 0, 1).map { segments[it].id }, stored.map { it.segment })
    ids.forEach(store::remove)
    assertEquals(3, count("fix"))
    assertEquals(1, count("segment"))
  }

  @Test
  fun anImportThatFailsLeavesNothing() {
    record(0, fixes = 3)
    val broken = sequence {
      repeat(5000) { yield(fix(it.toLong())) }
      error("broken")
    }
    assertThrows(IllegalStateException::class.java) {
      store.import(listOf(imported(5000, sequenceOf(fix(5000))), imported(9000, broken)))
    }
    assertEquals(listOf(1, 1, 3), listOf("recording", "segment", "fix").map { count(it) })
  }

  /** What a killed process leaves are its files as they are at that moment. */
  @Test
  fun anImportThatIsKilledLeavesNothing() {
    record(0, fixes = 3)
    val files = listOf("", "-wal").map { suffix ->
      context.getDatabasePath("test.db$suffix") to context.getDatabasePath("killed.db$suffix")
    }
    context.deleteDatabase("killed.db")
    val before = files.sumOf { (from, _) -> from.length() }
    val fixes = sequence {
      repeat(100_000) { yield(fix(it.toLong())) }
      files.forEach { (from, to) -> from.copyTo(to) }
    }
    store.import(listOf(imported(5000, fixes)))
    assertEquals(100_003, count("fix"))
    // Without this the copy would show nothing: SQLite had written a part of the import.
    assertTrue(files.sumOf { (_, to) -> to.length() } > before + 1_000_000)
    RecordingStore(context, "killed.db").use { killed ->
      assertEquals(
        listOf(1, 1, 3),
        listOf("recording", "segment", "fix").map { count(it, killed.writableDatabase) },
      )
    }
    context.deleteDatabase("killed.db")
  }

  @Test
  fun aRunningRecordingKeepsItsFixesDuringAnImport() {
    store.start(0)
    val segment = running()
    store.add(segment, fix(1))
    var recorder: Thread? = null
    val fixes = sequence {
      repeat(1000) { yield(fix(5000L + it)) }
      recorder = thread { (2L..4L).forEach { store.add(segment, fix(it)) } }
      Thread.sleep(200)
      repeat(1000) { yield(fix(6000L + it)) }
    }
    val (id) = store.import(listOf(imported(5000, fixes)))
    recorder!!.join()
    val unfinished = store.unfinished()!!
    assertEquals(segment, unfinished.segments.single().id)
    assertEquals(listOf(1L, 2L, 3L, 4L), store.fixes(unfinished.id, 0, 10).map { it.fix.time })
    assertEquals(2000, store.fixes(id, 0, 3000).size)
    assertEquals(unfinished.id, store.finish(10, cutOff = false))
  }

  @Test
  fun commitsReachTheDisk() {
    val db = store.writableDatabase
    db.beginTransaction()
    try {
      // 2 is FULL: https://www.sqlite.org/pragma.html#pragma_synchronous
      db.rawQuery("PRAGMA synchronous", null).use {
        it.moveToFirst()
        assertEquals(2, it.getInt(0))
      }
    } finally {
      db.endTransaction()
    }
  }

  @Test
  fun theFirstReleasedSchemaIsUpgradedWithItsRecordings() {
    store.close()
    context.deleteDatabase("test.db")
    store = open(MIGRATIONS.take(1))
    store.writableDatabase.run {
      execSQL("INSERT INTO recording VALUES (1, 1000, 2000), (2, 5000, NULL)")
      execSQL("INSERT INTO segment VALUES (1, 1, 'START', 1000, 2000), (2, 2, 'START', 5000, NULL)")
      execSQL("INSERT INTO fix (segment_id, time, lat, lon) VALUES (1, 1500, 43.418, -89.745)")
      assertEquals(1, version)
    }
    store.close()
    store = open()
    assertEquals(listOf(FinishedRecording(1, 1000, 2000, null)), store.finished())
    assertEquals(listOf(Fix(1500, 43.418, -89.745)), store.fixes(1, 0, 10).map { it.fix })
    assertEquals(2L, store.unfinished()!!.id)
    store.saveSummary(1, Summary("a", 1.5, 1000))
    assertEquals(Summary("a", 1.5, 1000), store.finished().single().summary)
  }

  @Test
  fun aMigrationKeepsTheRecordings() {
    store.start(0)
    store.add(running(), fix(1))
    store.close()
    store = open(MIGRATIONS + listOf(listOf("ALTER TABLE recording ADD COLUMN name TEXT")))
    assertEquals(MIGRATIONS.size + 1, store.writableDatabase.version)
    assertEquals(listOf(fix(1)), store.fixes(store.unfinished()!!.id, 0, 10).map { it.fix })
    store.writableDatabase.execSQL("UPDATE recording SET name = 'x'")
  }

  @Test
  fun aLocationIsOldByTheClockOfTheDeviceNotByItsTime() {
    val location = Location("gps").apply {
      time = 7
      elapsedRealtimeNanos = 1000
    }
    assertEquals(listOf(false, false, true), listOf(999L, 1000L, 1001L).map(location::isBefore))
  }

  @Test
  fun whatTheLocationLacksIsNull() {
    val location = Location("gps").apply {
      time = 7
      latitude = 43.418
      longitude = -89.745
    }
    assertEquals(Fix(7, 43.418, -89.745), location.toFix())
    location.accuracy = 4.5f
    location.altitude = 290.25
    location.verticalAccuracyMeters = 2.5f
    location.speed = 1.5f
    location.speedAccuracyMetersPerSecond = 0.25f
    assertEquals(fix(7), location.toFix())
  }
}
