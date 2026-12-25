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
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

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
