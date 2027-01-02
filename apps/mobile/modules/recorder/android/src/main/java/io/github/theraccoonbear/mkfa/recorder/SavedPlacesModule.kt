package io.github.theraccoonbear.mkfa.recorder

import android.content.Context
import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class FactRecord : Record {
  @Field val source: String = ""
  @Field val lat: Double? = null
  @Field val lon: Double? = null
  @Field val address: String? = null
  @Field val kinds: String? = null
}

class PlaceRecord : Record {
  @Field val cid: String? = null
  @Field val cellId: String? = null
  @Field val url: String? = null
  @Field val name: String? = null
  @Field val title: String? = null
  @Field val note: String? = null
  @Field val tags: String? = null
  @Field val comment: String? = null
  @Field val facts: List<FactRecord> = emptyList()
}

class ListRecord : Record {
  @Field val name: String = ""
  @Field val description: String? = null
  @Field val exportedAt: Long? = null
  @Field val replaces: Long? = null
  @Field val places: List<PlaceRecord> = emptyList()
}

class CorrectionRecord : Record {
  @Field val place: Long = 0
  @Field val field: String = ""
  @Field val value: String? = null
}

class LookupRecord : Record {
  @Field val place: Long = 0
  @Field val state: String = ""
  @Field val version: String = ""
  @Field val confidence: Double? = null
  @Field val candidates: String? = null
  @Field val facts: List<FactRecord> = emptyList()
}

/**
 * The interface is described in src/places/store.ts of the app. Everything runs on threads of its
 * own: the one that modules share has to go on answering for the recorder.
 */
class SavedPlacesModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val store by lazy { SavedPlaceStore.of(context) }

  override fun definition() = ModuleDefinition {
    Name("MkfaSavedPlaces")

    AsyncFunction("isExport") Coroutine { uri: String ->
      withContext(Dispatchers.IO) { isExport(context, Uri.parse(uri)) }
    }

    AsyncFunction("readExport") Coroutine { uri: String ->
      withContext(Dispatchers.IO) {
        try {
          val files = readExport(context, Uri.parse(uri))
          mapOf("files" to files.map { mapOf("name" to it.name, "text" to it.text, "time" to it.time) })
        } catch (e: ExportFault) {
          mapOf("fault" to e.key)
        }
      }
    }

    AsyncFunction("lists") Coroutine { ->
      withContext(Dispatchers.IO) {
        val lists = store.lists().map {
          mapOf(
            "id" to it.id, "name" to it.name, "description" to it.description,
            "exportedAt" to it.exportedAt, "places" to it.places, "origin" to it.origin,
          )
        }
        ShareTargets.publish(context, store)
        // Afterwards, since damage may only have shown now.
        mapOf("lists" to lists, "damagedFiles" to store.damaged)
      }
    }

    AsyncFunction("places") Coroutine { list: Long ->
      withContext(Dispatchers.IO) {
        store.places(list).map { place ->
          mapOf(
            "id" to place.id, "title" to place.title, "note" to place.note, "url" to place.url,
            "tags" to place.tags, "comment" to place.comment, "lookup" to place.lookup,
            "text" to place.text, "candidates" to place.candidates, "facts" to place.facts.map(::toMap),
            "corrections" to place.corrections,
          )
        }
      }
    }

    AsyncFunction("add") Coroutine { lists: List<ListRecord> ->
      withContext(Dispatchers.IO) {
        store.import(lists.map { toNewList(it) }, System.currentTimeMillis())
          .also { ShareTargets.publish(context, store) }
      }
    }

    AsyncFunction("remove") Coroutine { list: Long ->
      withContext(Dispatchers.IO) {
        store.remove(list)
        ShareTargets.publish(context, store)
      }
    }

    AsyncFunction("removeImported") Coroutine { ->
      withContext(Dispatchers.IO) {
        store.removeImported()
        ShareTargets.publish(context, store)
      }
    }

    AsyncFunction("make") Coroutine { name: String ->
      withContext(Dispatchers.IO) {
        store.make(name, System.currentTimeMillis()).also { ShareTargets.publish(context, store) }
      }
    }

    AsyncFunction("rename") Coroutine { list: Long, name: String ->
      withContext(Dispatchers.IO) {
        store.rename(list, name)
        ShareTargets.publish(context, store)
      }
    }

    AsyncFunction("savedAt") Coroutine { name: String, lat: Double, lon: Double ->
      withContext(Dispatchers.IO) { store.savedAt(name, lat, lon) }
    }

    AsyncFunction("listsWith") Coroutine { place: Long ->
      withContext(Dispatchers.IO) { store.listsWith(place) }
    }

    AsyncFunction("save") Coroutine { list: Long, id: Long?, place: PlaceRecord ->
      withContext(Dispatchers.IO) {
        store.save(list, id, toNewPlace(place), System.currentTimeMillis())
          .also { ShareTargets.publish(context, store) }
      }
    }

    AsyncFunction("correct") Coroutine { corrections: List<CorrectionRecord> ->
      withContext(Dispatchers.IO) {
        store.correct(
          corrections.map { Correction(it.place, it.field, it.value) }, System.currentTimeMillis(),
        )
      }
    }

    AsyncFunction("takeOut") Coroutine { list: Long, place: Long ->
      withContext(Dispatchers.IO) { store.takeOut(list, place, System.currentTimeMillis()) }
    }

    AsyncFunction("putBack") Coroutine { list: Long, place: Long ->
      withContext(Dispatchers.IO) { store.putBack(list, place) }
    }

    AsyncFunction("unread") Coroutine { ->
      withContext(Dispatchers.IO) {
        store.unread().map { (place, text) -> mapOf("place" to place, "text" to text) }
      }
    }

    AsyncFunction("describe") Coroutine { place: Long, known: PlaceRecord ->
      withContext(Dispatchers.IO) { store.describe(place, toNewPlace(known), System.currentTimeMillis()) }
    }

    AsyncFunction("toLookUp") Coroutine { ->
      withContext(Dispatchers.IO) {
        store.toLookUp().map {
          mapOf(
            "id" to it.id, "name" to it.name, "cellId" to it.cellId, "version" to it.version,
            "facts" to it.facts.map(::toMap),
          )
        }
      }
    }

    AsyncFunction("storeLookups") Coroutine { lookups: List<LookupRecord> ->
      withContext(Dispatchers.IO) {
        store.storeLookups(
          lookups.map {
            Lookup(it.place, it.state, it.version, it.confidence, it.candidates, it.facts.map(::toFact))
          },
          System.currentTimeMillis(),
        )
      }
    }

    AsyncFunction("areShareTargets") Coroutine { ->
      withContext(Dispatchers.IO) { ShareTargets.areOn(context) }
    }

    AsyncFunction("setShareTargets") Coroutine { on: Boolean ->
      withContext(Dispatchers.IO) { ShareTargets.set(context, store, on) }
    }
  }

  private fun toNewList(list: ListRecord) = NewList(
    list.name, list.description, list.exportedAt, list.replaces, list.places.map(::toNewPlace),
  )

  private fun toNewPlace(place: PlaceRecord) = NewPlace(
    place.cid, place.cellId, place.url, place.name, place.title, place.note, place.tags, place.comment,
    place.facts.map(::toFact),
  )

  private fun toFact(fact: FactRecord) = Fact(fact.source, fact.lat, fact.lon, fact.address, fact.kinds)

  private fun toMap(fact: Fact) = mapOf(
    "source" to fact.source, "lat" to fact.lat, "lon" to fact.lon, "address" to fact.address,
    "kinds" to fact.kinds,
  )
}
