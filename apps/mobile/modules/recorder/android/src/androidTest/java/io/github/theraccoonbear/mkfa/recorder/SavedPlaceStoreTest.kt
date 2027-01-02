package io.github.theraccoonbear.mkfa.recorder

import android.database.sqlite.SQLiteConstraintException
import android.database.sqlite.SQLiteDatabase
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.RandomAccessFile

/**
 * Against the SQLite of the device (ADR-1210). Wrigley Field has the ids of Google's own example;
 * the others are made up.
 */
@RunWith(AndroidJUnit4::class)
class SavedPlaceStoreTest {
  private val context = InstrumentationRegistry.getInstrumentation().targetContext
  private val directory = File(context.filesDir, "places")
  private val database = File(directory, "places.db")
  private lateinit var store: SavedPlaceStore

  private val field = NewPlace(
    cid = "1cea3ee176ddd646", cellId = "880fd3b2e59adf21", url = "https://www.google.com/maps/place/Wrigley+Field",
    name = "Wrigley Field", title = "Wrigley Field", note = "Tour", tags = """["Date night"]""", comment = "c",
  )
  private val pin = NewPlace(
    url = "https://www.google.com/maps/search/43.418,-89.745", title = "Dropped pin",
    facts = listOf(Fact("address", 43.418, -89.745)),
  )
  private val nameOnly = NewPlace(title = "Devil's Lake")

  private fun list(name: String, vararg places: NewPlace, replaces: Long? = null) =
    NewList(name, null, 500, replaces, places.toList())

  private fun titles(list: Long) = store.places(list).map { it.title }

  private fun count(table: String) = sql { db ->
    db.rawQuery("SELECT count(*) FROM $table", null).map { it.getInt(0) }.first()
  }

  /** Beside the store, as what comes later will write. */
  private fun <T> sql(block: (SQLiteDatabase) -> T): T = block(store.writableDatabase)

  @Before
  fun create() {
    directory.deleteRecursively()
    directory.mkdirs()
    store = SavedPlaceStore(context, database.path)
  }

  @After
  fun close() {
    store.close()
    directory.deleteRecursively()
  }

  @Test
  fun listsAreReadBackAsTheyWereStoredAlsoAfterARestart() {
    val (food, hikes) = store.import(
      listOf(NewList("food", "Good ones", 500, null, listOf(field)), list("Hikes", pin, nameOnly)), 1000,
    )
    store.close()
    store = SavedPlaceStore(context, database.path)
    assertEquals(
      listOf(SavedList(food, "food", "Good ones", 500, 1), SavedList(hikes, "Hikes", null, 500, 2)),
      store.lists(),
    )
    val stored = store.places(food).single()
    assertEquals(
      SavedPlace(
        stored.id, "Wrigley Field", "Tour", field.url, """["Date night"]""", "c", null, emptyList(),
      ),
      stored,
    )
    assertEquals(listOf("Dropped pin", "Devil's Lake"), titles(hikes))
    assertEquals(pin.facts, store.places(hikes).first().facts)
  }

  @Test
  fun aPlaceInTwoListsIsOnePlaceWithANoteInEach() {
    val (one, two) = store.import(
      listOf(list("One", field), list("Two", field.copy(note = "Other", url = "https://maps.google.com/?cid=1"))),
      1000,
    )
    val (first, second) = listOf(one, two).map { store.places(it).single() }
    assertEquals(first.id, second.id)
    assertEquals(listOf("Tour", "Other"), listOf(first.note, second.note))
    store.remove(one)
    assertEquals(listOf(second), store.places(two))
    store.remove(two)
    assertEquals(0, count("place"))
  }

  @Test
  fun replacingAListKeepsWhatDidNotComeFromAnExport() {
    val id = store.import(listOf(list("One", field, pin, nameOnly)), 1000).single()
    val before = store.places(id)
    val (fieldId, pinId, nameId) = before.map { it.id }
    sql { db ->
      // As sharing, a correction and taking out of a list will write it.
      db.execSQL("INSERT INTO place (id, name, created_at) VALUES (100, 'Shared', 1)")
      db.execSQL(
        "INSERT INTO membership (list_id, place_id, origin, text, added_at) VALUES (?, 100, 'share', 'x', 1)",
        arrayOf(id),
      )
      db.execSQL("INSERT INTO correction VALUES (?, 'kinds', '[]', 1)", arrayOf(pinId))
      db.execSQL("UPDATE membership SET removed_at = 1 WHERE place_id = ?", arrayOf(fieldId))
    }
    val again = nameOnly.copy(note = "New")
    assertEquals(
      listOf(id),
      store.import(listOf(list("One", field, again, replaces = id)), 2000),
    )
    val after = store.places(id)
    // Wrigley Field was taken out here and stays out; the pin is not in the export any more.
    assertEquals(listOf("Devil's Lake" to "New", "Shared" to null), after.map { it.title to it.note })
    assertEquals(nameId, after.first().id)
    assertEquals(1, count("correction"))
    assertEquals(4, count("place"))

    store.removeImported()
    assertEquals(listOf("Shared"), titles(id))
    assertEquals(1, count("place"))
  }

  @Test
  fun theSameExportTwiceChangesNothing() {
    val id = store.import(listOf(list("One", field, pin, nameOnly)), 1000).single()
    val before = store.places(id)
    store.import(listOf(list("One", field, pin, nameOnly, replaces = id)), 2000)
    assertEquals(before, store.places(id))
    assertEquals(listOf(3, 3, 1), listOf("place", "membership", "fact").map(::count))
  }

  @Test
  fun anImportThatFailsLeavesNothing() {
    val broken = list("Two", NewPlace(title = "x", facts = listOf(Fact("address", 1.0, 2.0))))
    sql { db ->
      db.execSQL("CREATE TRIGGER fail BEFORE INSERT ON fact BEGIN SELECT RAISE(ABORT, 'full'); END")
    }
    assertThrows(SQLiteConstraintException::class.java) {
      store.import(listOf(list("One", field), broken), 1000)
    }
    assertEquals(emptyList<SavedList>(), store.lists())
    assertEquals(0, count("place"))
  }

  @Test
  fun aDamagedFileIsKeptAndANewOneBegins() {
    store.import(listOf(list("One", field)), 1000)
    store.close()
    RandomAccessFile(database, "rw").use { it.write(ByteArray(100) { 0x5a }) }
    val bytes = database.readBytes()
    store = SavedPlaceStore(context, database.path)
    val since = System.currentTimeMillis()
    assertEquals(emptyList<SavedList>(), store.lists())
    assertEquals(1, store.damaged)
    assertArrayEquals(bytes, File(directory, "places-damaged-1.db").readBytes())
    val id = store.import(listOf(list("One", field)), 2000).single()
    assertEquals(true, id > since - 1000)
    assertEquals(listOf("Wrigley Field"), titles(id))
  }

  private val link = "https://maps.app.goo.gl/AbCdEf123456"
  private val text = "Example Bakery\n$link?g_st=ac"

  private fun share(list: Long?, now: Long, url: String = link) = store.share(text, url, list, "Want to go", now)

  @Test
  fun aSharedPlaceIsStoredOnceInTheListThatWasChosenOrUsedLast() {
    val (one, two) = store.import(listOf(list("One", field), list("Two", pin)), 1000)
    val first = share(two, 2000)
    assertEquals(listOf(two, 2, true), listOf(first.list.id, first.list.places, first.isNew))
    assertEquals(text, store.places(two).last().text)
    assertEquals(link, store.places(two).last().url)
    assertEquals(listOf(two, one), store.listsByUse().map { it.id })
    val again = share(null, 3000)
    assertEquals(listOf(two, 2, false), listOf(again.list.id, again.list.places, again.isNew))
    store.undo(again)
    assertEquals(2, store.places(two).size)
    // A target can be of a list that is gone.
    assertEquals(two, share(99, 4000).list.id)

    val moved = store.move(first, text, link, one, 5000)
    assertEquals(listOf(one, true), listOf(moved.list.id, moved.isNew))
    assertEquals(listOf(listOf("Wrigley Field", null), listOf("Dropped pin")), listOf(titles(one), titles(two)))
    store.undo(moved)
    assertEquals(listOf("Wrigley Field"), titles(one))
    assertEquals(2, count("place"))
  }

  @Test
  fun theFirstSharedPlaceMakesAListAndUndoTakesItAway() {
    val shared = share(null, 1000)
    assertEquals(listOf(SavedList(shared.list.id, "Want to go", null, null, 1)), store.lists())
    store.undo(shared)
    assertEquals(listOf(0, 0, 0), listOf("list", "place", "membership").map(::count))
  }

  @Test
  fun aPlaceThatWasTakenOutComesBackBySharingAndUndoTakesItOutAgain() {
    val shared = share(null, 1000)
    sql { it.execSQL("UPDATE membership SET removed_at = 1500") }
    val again = share(null, 2000)
    assertEquals(listOf(true, 1500L, 1), listOf(again.isNew, again.removedAt, store.places(shared.list.id).size))
    store.undo(again)
    assertEquals(0, store.places(shared.list.id).size)
    assertEquals(1, count("membership"))
  }

  @Test
  fun whatASharedTextSaysIsAddedAndAnExportKeepsThePlace() {
    val id = store.import(listOf(list("One", field)), 1000).single()
    val place = share(id, 2000).place
    assertEquals(mapOf(place to text), store.unread())
    // Another place has this id: joining them is for a later export.
    store.describe(place, NewPlace(name = "Example Bakery", cid = field.cid, facts = pin.facts), 3000)
    assertEquals(emptyMap<Long, String>(), store.unread())
    val stored = store.places(id).last()
    assertEquals(listOf("Example Bakery", pin.facts, text), listOf(stored.title, stored.facts, stored.text))
    store.import(listOf(list("One", replaces = id)), 4000)
    assertEquals(listOf("Example Bakery"), titles(id))
    store.describe(99, NewPlace(name = "x", facts = pin.facts), 5000)
    assertEquals(1, count("fact"))
  }

  private fun lookup(place: Long, state: String, vararg facts: Fact) =
    Lookup(place, state, "v1", 0.95, """[{"name":"x"}]""", facts.toList())

  @Test
  fun aLookupIsKeptAndChangesNothingElseAboutThePlace() {
    val (one, two) = store.import(
      listOf(list("One", pin.copy(title = null, name = "In the address")), list("Two", field, pin)), 1000,
    )
    val (fieldId, pinId) = store.places(two).map { it.id }
    sql { it.execSQL("INSERT INTO correction VALUES (?, 'kinds', '[\"bar\"]', 1)", arrayOf(pinId)) }
    assertEquals(
      listOf(
        PlaceToLookUp(pinId, "Dropped pin", null, pin.facts, null),
        PlaceToLookUp(fieldId, "Wrigley Field", field.cellId, emptyList(), null),
      ).sortedBy { it.id },
      store.toLookUp(),
    )
    val found = Fact("data", 43.5, -89.5, kinds = """["sight"]""")
    store.storeLookups(
      listOf(lookup(pinId, "matched", found), lookup(fieldId, "suggested"), lookup(99, "none", found)), 2000,
    )
    store.close()
    store = SavedPlaceStore(context, database.path)
    assertEquals(listOf("v1", "v1"), store.toLookUp().map { it.version })
    val (suggested, matched) = store.places(two)
    assertEquals(
      listOf("suggested", """[{"name":"x"}]""", emptyList<Fact>()),
      listOf(suggested.lookup, suggested.candidates, suggested.facts),
    )
    assertEquals(listOf("matched", pin.facts + found), listOf(matched.lookup, matched.facts))

    // A later result takes the place of the earlier one, and of nothing else.
    store.storeLookups(listOf(lookup(pinId, "none")), 3000)
    assertEquals(pin.facts, store.places(two).last().facts)
    assertThrows(IllegalArgumentException::class.java) {
      store.storeLookups(listOf(lookup(pinId, "matched", Fact("address", 1.0, 2.0))), 4000)
    }
    assertEquals(pin.facts, store.places(two).last().facts)
    assertEquals(
      listOf("""["bar"]"""),
      sql { db -> db.rawQuery("SELECT value FROM correction", null).map { it.getString(0) } },
    )
    store.remove(one)
    store.remove(two)
    assertEquals(0, count("lookup"))
  }

  @Test
  fun aPlaceThatWasTakenOutIsNotLookedUp() {
    store.import(listOf(list("One", field)), 1000)
    sql { it.execSQL("UPDATE membership SET removed_at = 1") }
    assertEquals(emptyList<PlaceToLookUp>(), store.toLookUp())
  }

  @Test
  fun thePlaceDataAndItsLicencesAreInTheApp() {
    val files = context.assets.list("").orEmpty().toSet()
    assertEquals(
      emptySet<String>(),
      setOf(
        "businesses.places", "outdoors.places", "ODbL-1.0.txt", "CDLA-Permissive-2.0.txt", "Apache-2.0.txt",
        "CC0-1.0.txt", "FOURSQUARE-NOTICE.txt",
      ) - files,
    )
  }
}
