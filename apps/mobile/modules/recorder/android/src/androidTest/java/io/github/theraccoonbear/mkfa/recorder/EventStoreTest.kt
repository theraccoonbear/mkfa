package io.github.theraccoonbear.mkfa.recorder

import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.location.GnssStatus
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Against the SQLite of the device. The positions are a public landmark, Devil's Lake. */
@RunWith(AndroidJUnit4::class)
class EventStoreTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private lateinit var events: EventStore

  @Before
  fun create() {
    context.deleteDatabase("events-test.db")
    context.deleteDatabase("kept.db")
    events = EventStore(context, "events-test.db")
  }

  @After
  fun close() = events.close()

  private fun event(recording: Long, time: Long, kind: EventKind = EventKind.LOCATION_OFF) =
    Event(recording, 10 * recording, time, kind)

  private fun times(recording: Long) = events.of(recording)?.map { it.time }

  @Test
  fun eventsAreReadBackInTheirOrder() {
    val power = mapOf("powerSave" to true, "lightDoze" to null)
    events.add(event(1, 500))
    // The clock of the phone may be set back.
    events.add(Event(1, 11, 400, EventKind.NO_FIX, mapOf("lastFix" to null, "length" to 5000L, "power" to power)))
    events.add(event(2, 450))
    assertEquals(
      listOf(
        StoredEvent(1, 10, 500, "locationOff", "{}"),
        StoredEvent(2, 11, 400, "noFix", """{"length":5000,"power":{"powerSave":true}}"""),
      ),
      events.of(1),
    )
    assertNull(events.of(3))
  }

  @Test
  fun aFlickeringStateEndsAtTheLimit() {
    events.add(event(2, 1))
    repeat(MAX_EVENTS + 100) {
      events.add(event(1, it.toLong(), if (it % 2 == 0) EventKind.LOCATION_OFF else EventKind.LOCATION_ON))
    }
    val kept = events.of(1)!!
    assertEquals(2000, kept.size)
    assertEquals(listOf("locationOff", "limit"), kept.takeLast(2).map { it.kind })
    assertEquals((0L until 2000L).toList(), kept.map { it.time })
    events.add(event(2, 2))
    assertEquals(listOf(1L, 2L), times(2))
  }

  @Test
  fun whatCannotBeWrittenIsWrittenLater() {
    // A file where the directory should be: the database cannot be opened.
    val directory = File(context.filesDir, "events-blocked").apply { deleteRecursively() }
    directory.writeText("")
    EventStore(context, File(directory, "events.db").path).use { blocked ->
      repeat(3) { blocked.add(event(1, it.toLong())) }
      blocked.prune { setOf(1) }
      directory.delete()
      blocked.add(event(1, 3))
      assertEquals(listOf(0L, 1L, 2L, 3L), blocked.of(1)?.map { it.time })
    }
    directory.deleteRecursively()
  }

  @Test
  fun eventsGoWithTheirRecording() {
    listOf(1L, 2L, 3L).forEach { events.add(event(it, it)) }
    events.prune { setOf(1, 3) }
    assertEquals(listOf(listOf(1L), null, listOf(3L)), listOf(1L, 2L, 3L).map(::times))
    // When it is not known which recordings there are, everything stays.
    events.prune { error("no recordings to be read") }
    assertEquals(listOf(1L), times(1))
  }

  /** Every value of every table with its type, the schema and its version. */
  private fun contents(db: SQLiteDatabase): Map<String, List<List<Any?>>> {
    fun rows(sql: String) = db.rawQuery(sql, null).map { row ->
      (0 until row.columnCount).map {
        when (row.getType(it)) {
          Cursor.FIELD_TYPE_NULL -> null
          Cursor.FIELD_TYPE_INTEGER -> row.getLong(it)
          Cursor.FIELD_TYPE_FLOAT -> row.getDouble(it).toBits()
          else -> row.getString(it)
        }
      }
    }
    val tables = rows("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    return tables.map { "${it.single()}" }.associateWith { rows("SELECT rowid, * FROM $it ORDER BY rowid") } +
      ("schema" to rows("SELECT type, name, sql FROM sqlite_master ORDER BY name")) +
      ("version" to rows("PRAGMA user_version"))
  }

  /** What a build from before the events does with the file: version 2, and no other. */
  private fun olderBuild() = object : SQLiteOpenHelper(context, "kept.db", null, 2) {
    override fun onCreate(db: SQLiteDatabase) = error("the file is gone")

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) =
      error("the file is older: $oldVersion")
    // onDowngrade throws by itself.
  }

  @Test
  fun recordingsStayAsTheyAreAndAnOlderBuildOpensThem() {
    RecordingStore(context, "kept.db").use { store ->
      store.writableDatabase.run {
        execSQL(
          """INSERT INTO recording VALUES (1, 1000, 2000, 'a', 12.5, 1000), (3, 1500, 1800, NULL, NULL, NULL),
            (7, 5000, NULL, NULL, NULL, NULL)""",
        )
        execSQL(
          """INSERT INTO segment VALUES (1, 1, 'START', 1000, 1400), (2, 1, 'RESUME', 1500, 2000),
            (4, 3, 'IMPORT', 1500, 1800), (9, 7, 'START', 5000, NULL), (10, 7, 'RESTART', 6000, NULL)""",
        )
        execSQL(
          """INSERT INTO fix VALUES (1, 1, 1100, 43.418, -89.745, 4.5, 290.25, 2.5, 1.5, 0.25),
            (2, 2, 1600, 43.41800000000001, -89.74500000000002, NULL, NULL, NULL, NULL, NULL),
            (5, 4, 1500, 43.418, -89.745, NULL, 254.75, NULL, NULL, NULL),
            (6, 10, 6100, 43.418, -89.745, 3.7899999618530273, 0.1, 0.2, 0.3, 0.4)""",
        )
      }
      val before = contents(store.writableDatabase)
      assertEquals(listOf(listOf(2L)), before["version"])
      assertEquals(listOf(3, 5, 4), listOf("recording", "segment", "fix").map { before[it]?.size })

      // All that this build does to them while it notes events.
      assertNull(events.of(1))
      events.prune(store::ids)
      val running = store.unfinished()!!
      EventKind.entries.forEach { events.add(Event(running.id, running.segments.last().id, 6200, it)) }
      events.add(event(2, 1))
      events.prune(store::ids)
      assertEquals(EventKind.entries.size, times(7)?.size)
      assertNull(events.of(2))
      assertEquals(before, contents(store.writableDatabase))
      store.close()
      olderBuild().use { assertEquals(before, contents(it.writableDatabase)) }

      // The older build removes one, and knows nothing of events.
      events.add(event(3, 1))
      olderBuild().use { older ->
        older.writableDatabase.setForeignKeyConstraintsEnabled(true)
        older.writableDatabase.execSQL("DELETE FROM recording WHERE id = 3")
      }
      RecordingStore(context, "kept.db").use { events.prune(it::ids) }
      assertNull(events.of(3))
      assertEquals(EventKind.entries.size, times(7)?.size)
    }
  }

  @Test
  fun satellitesAreCountedAndNotNamed() {
    fun GnssStatus.Builder.add(svid: Int, signal: Float, used: Boolean) = addSatellite(
      GnssStatus.CONSTELLATION_GPS, svid, signal, 45f, 123f, true, true, used, false, 0f, false, 0f,
    )
    val status = GnssStatus.Builder()
      .add(1, 30f, true).add(2, 20.5f, true).add(3, 10f, false).add(4, 0f, false)
      .build()
    // (30 + 20.5 + 10) / 3 = 20.17
    assertEquals(
      mapOf("visible" to 4, "used" to 2, "meanSignal" to 20.2, "bestSignal" to 30.0),
      summaryOf(status),
    )
    assertEquals(
      mapOf("visible" to 0, "used" to 0, "meanSignal" to null, "bestSignal" to null),
      summaryOf(GnssStatus.Builder().build()),
    )
  }
}
