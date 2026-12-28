package io.github.theraccoonbear.mkfa.recorder

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.File

/** A database and what SQLite keeps beside it. The log can hold the newest commits. */
private val SUFFIXES = listOf("", "-wal", "-shm", "-journal")

/**
 * Puts a damaged database aside under a name that is free, such as recordings-damaged-1.db
 * (ADR-1173). Never deletes a file and never writes over one. The database has to be closed:
 * SQLite does not notice that a file gets another name.
 */
internal class DamagedFiles(
  private val database: File,
  private val move: (File, File) -> Boolean,
) {
  private val directory = checkNotNull(database.parentFile)
  private val name = Regex(Regex.escape(database.nameWithoutExtension) + "-damaged-(\\d+)\\.db(-\\w+)?")

  fun count() = numbers().distinct().size

  /**
   * Whether there is a log without its database, as when moving them was broken off. SQLite
   * would delete the log.
   */
  fun isTornApart() = (!database.exists() && beside("-journal").length() > 0) ||
    (database.length() == 0L && beside("-wal").length() > 0)

  /** False when a file could not be moved; the next call goes on with the rest. */
  fun keep(): Boolean {
    val last = numbers().maxOrNull() ?: 0
    val files = SUFFIXES.filter { beside(it).exists() }
    // The rest of a move that was broken off belongs to the last one.
    val isRest = last > 0 && !database.exists() && files.none { kept(last, it).exists() }
    val number = if (isRest) last else last + 1
    // The database first: without it nothing can be mistaken for a whole one.
    for (suffix in files) {
      if (kept(number, suffix).exists() || !move(beside(suffix), kept(number, suffix))) return false
    }
    sync()
    return true
  }

  private fun beside(suffix: String) = File(database.path + suffix)

  private fun kept(number: Int, suffix: String) =
    File(directory, "${database.nameWithoutExtension}-damaged-$number.db$suffix")

  private fun numbers() = directory.list().orEmpty()
    .mapNotNull { name.matchEntire(it)?.groupValues?.get(1)?.toIntOrNull() }

  /** Without this, an empty battery could bring the old names back. */
  private fun sync() {
    try {
      val descriptor = Os.open(directory.path, OsConstants.O_RDONLY, 0)
      try {
        Os.fsync(descriptor)
      } finally {
        Os.close(descriptor)
      }
    } catch (e: ErrnoException) {
      // Then the names reach the disk a little later.
    }
  }
}
