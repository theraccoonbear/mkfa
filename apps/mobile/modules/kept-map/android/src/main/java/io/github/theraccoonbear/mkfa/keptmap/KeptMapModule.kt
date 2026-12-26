package io.github.theraccoonbear.mkfa.keptmap

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.maplibre.android.MapLibre
import org.maplibre.android.offline.OfflineManager
import org.maplibre.android.storage.FileSource

/** The year 2100, in seconds: MapLibre does not ask a server for what has not expired. */
private const val NEVER = 4_102_444_800L

/** The one part of MapLibre's offline store that MapLibre React Native does not pass on (ADR-1114). */
class KeptMapModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MkfaKeptMap")

    AsyncFunction("ready") {
      store()
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("putStyle") { url: String, style: String ->
      store().putResourceWithUrl(url, style.toByteArray(), 0, NEVER, null, false)
    }.runOnQueue(Queues.MAIN)
  }

  private fun store(): OfflineManager {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    MapLibre.getInstance(context)
    FileSource.getInstance(context).activate()
    return OfflineManager.getInstance(context)
  }
}
