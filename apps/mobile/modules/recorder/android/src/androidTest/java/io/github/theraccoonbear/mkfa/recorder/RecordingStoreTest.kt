package io.github.theraccoonbear.mkfa.recorder

import android.database.sqlite.SQLiteConstraintException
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
    val finished = store.lastFinished()!!
    assertEquals(id, finished.id)
    assertEquals(100L, finished.endedAt)
    assertEquals(100L, finished.segments.single().endedAt)
  }

  @Test
  fun aRecordingThatWasCutOffEndsWithItsLastFix() {
    store.start(0)
    store.add(running(), fix(50))
    store.finish(9999, cutOff = true)
    val finished = store.lastFinished()!!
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
    assertEquals(kept, store.lastFinished()!!.id)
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
