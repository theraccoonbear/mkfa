package io.github.theraccoonbear.mkfa.recorder

import android.content.Context
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * The lists as targets of their own in Android's share sheet, which are shortcuts of the app. Which
 * of them it shows, Android decides; the ones used last come first. They can be switched off,
 * because the sheet shows their names.
 */
object ShareTargets {
  /** As in res/xml/share_targets.xml. */
  private const val CATEGORY = "io.github.theraccoonbear.mkfa.category.LIST"
  private const val PREFIX = "list-"
  private const val OFF = "off"

  /** The list whose target was chosen. */
  fun listOf(shortcut: String?): Long? = shortcut?.removePrefix(PREFIX)?.toLongOrNull()

  private fun settings(context: Context) = context.getSharedPreferences("share-targets", Context.MODE_PRIVATE)

  /** Null where Android has no such targets. */
  fun areOn(context: Context): Boolean? =
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) null else !settings(context).getBoolean(OFF, false)

  fun set(context: Context, store: SavedPlaceStore, on: Boolean) {
    settings(context).edit().putBoolean(OFF, !on).commit()
    publish(context, store)
  }

  /** Never throws: the lists are stored, whether or not Android takes their names. */
  fun publish(context: Context, store: SavedPlaceStore) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
    runCatching {
      val manager = context.getSystemService(ShortcutManager::class.java)
      val lists = if (areOn(context) == true) store.listsByUse() else emptyList()
      manager.setDynamicShortcuts(
        lists.take(manager.maxShortcutCountPerActivity).mapIndexed { rank, list -> shortcut(context, list, rank) },
      )
    }
  }

  @RequiresApi(Build.VERSION_CODES.Q)
  private fun shortcut(context: Context, list: SavedList, rank: Int) =
    ShortcutInfo.Builder(context, "$PREFIX${list.id}")
      .setShortLabel(list.name.ifBlank { context.getString(R.string.share_list) })
      .setIcon(Icon.createWithResource(context, context.applicationInfo.icon))
      .setCategories(setOf(CATEGORY))
      .setRank(rank)
      // For the menu of the app's icon, which has them too.
      .setIntent(checkNotNull(context.packageManager.getLaunchIntentForPackage(context.packageName)))
      .build()
}
