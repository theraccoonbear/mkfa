package io.github.theraccoonbear.mkfa.recorder

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.EOFException
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.util.zip.ZipException
import java.util.zip.ZipInputStream

/** A CSV file, from an archive or on its own. */
class ExportFile(
  /** Without its folder and ".csv"; null when the other app does not say. */
  val name: String?,
  val text: String,
  /** When it was put into the archive. */
  val time: Long?,
)

/** An archive that is not read. */
class ExportFault(val key: String) : IOException(key)

private fun damaged() = ExportFault("damaged")
private fun large() = ExportFault("large")

/** What is read at most. Nothing but the CSV files is kept in memory, and nothing is written. */
class ExportLimits(
  val files: Int = 20_000,
  /** Bytes of all files of an archive, unpacked, and of the archive itself. */
  val unpacked: Long = 1L shl 30,
  /** Bytes of all CSV files together. */
  val text: Int = 32 shl 20,
)

/** An end record is the last thing in an archive, before a comment of at most 64 KB. */
private const val END_RECORD = 0x504b0506
private val END_LENGTH = 22L..22L + 65_535
private const val BUFFER = 1 shl 16

/**
 * The CSV files of an archive, or the one that the stream itself is. The archive is read from
 * its start to its end, so its size does not matter to the memory. Throws an ExportFault, or
 * what the stream throws.
 */
fun readExport(source: InputStream, name: String?, limits: ExportLimits = ExportLimits()): List<ExportFile> {
  val watched = WatchedStream(source, limits.unpacked)
  val input = BufferedInputStream(watched, BUFFER)
  try {
    if (isArchive(head(input, 4))) return readArchive(input, watched, limits)
    val bytes = ByteArrayOutputStream()
    input.copy(limits.text) { buffer, count -> bytes.write(buffer, 0, count) }
    return listOf(ExportFile(nameOf(name), bytes.toString("UTF-8"), null))
  } catch (e: ZipException) {
    throw damaged()
  } catch (e: EOFException) {
    throw damaged()
  } catch (e: IllegalArgumentException) {
    // A name that is not in the encoding that the archive says.
    throw damaged()
  } catch (e: OutOfMemoryError) {
    throw large()
  }
}

private fun readArchive(input: InputStream, watched: WatchedStream, limits: ExportLimits): List<ExportFile> {
  val found = mutableListOf<ExportFile>()
  val zip = ZipInputStream(input)
  var left = limits.unpacked
  var text = limits.text
  var files = 0
  while (true) {
    val entry = zip.nextEntry ?: break
    if (++files > limits.files) throw large()
    val isCsv = !entry.isDirectory && entry.name.endsWith(".csv", ignoreCase = true)
    val bytes = if (isCsv) ByteArrayOutputStream() else null
    left -= zip.copy(left) { buffer, count ->
      if (bytes == null) return@copy
      text -= count
      if (text < 0) throw large()
      bytes.write(buffer, 0, count)
    }
    if (bytes != null) {
      found.add(ExportFile(nameOf(entry.name), bytes.toString("UTF-8"), entry.time.takeIf { it > 0 }))
    }
  }
  // An archive that was cut off between two files would look like a whole one.
  input.copy(limits.unpacked) { _, _ -> }
  if (!watched.hasEnd) throw damaged()
  return found
}

private fun InputStream.copy(limit: Int, take: (ByteArray, Int) -> Unit) = copy(limit.toLong(), take)

/** Returns how many bytes there were. */
private fun InputStream.copy(limit: Long, take: (ByteArray, Int) -> Unit): Long {
  val buffer = ByteArray(BUFFER)
  var total = 0L
  while (true) {
    val count = read(buffer)
    if (count < 0) return total
    total += count
    if (total > limit) throw large()
    take(buffer, count)
  }
}

private fun nameOf(path: String?) = path?.substringAfterLast('/')
  ?.let { if (it.endsWith(".csv", ignoreCase = true)) it.dropLast(4) else it }
  ?.trim()?.ifEmpty { null }

private fun isArchive(head: ByteArray) = head.size == 4 && head[0] == 'P'.code.toByte() &&
  head[1] == 'K'.code.toByte() && (head[2].toInt() to head[3].toInt()) in listOf(3 to 4, 5 to 6)

/** The first bytes, which stay in the stream. */
private fun head(input: BufferedInputStream, length: Int): ByteArray {
  input.mark(length)
  val bytes = ByteArray(length)
  var size = 0
  while (size < length) {
    val count = input.read(bytes, size, length - size)
    if (count < 0) break
    size += count
  }
  input.reset()
  return bytes.copyOf(size)
}

/** Notes where the last end record of an archive went by. */
private class WatchedStream(source: InputStream, private val limit: Long) : FilterInputStream(source) {
  private var total = 0L
  private var last = 0
  private var end = -1L

  val hasEnd get() = end >= 0 && total - end in END_LENGTH

  override fun read(): Int = super.read().also { if (it >= 0) see(it) }

  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    val count = super.read(buffer, offset, length)
    for (i in offset until offset + count) see(buffer[i].toInt() and 0xff)
    return count
  }

  private fun see(byte: Int) {
    if (++total > limit) throw large()
    last = (last shl 8) or byte
    if (last == END_RECORD) end = total - 4
  }
}

private fun open(context: Context, uri: Uri): InputStream {
  require(uri.scheme == ContentResolver.SCHEME_CONTENT) { "not a content URI" }
  return checkNotNull(context.contentResolver.openInputStream(uri)) { "no stream" }
}

/** The name that the other app gives its file. */
private fun displayName(context: Context, uri: Uri): String? = try {
  context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
    ?.map { if (it.isNull(0)) null else it.getString(0) }?.firstOrNull()
} catch (e: RuntimeException) {
  null
}

fun readExport(context: Context, uri: Uri): List<ExportFile> =
  open(context, uri).use { readExport(it, displayName(context, uri)) }

/** Whether a file from another app is an archive or CSV. What begins like XML never is. */
fun isExport(context: Context, uri: Uri): Boolean {
  val head = open(context, uri).use { head(BufferedInputStream(it), 64) }
  if (isArchive(head.copyOf(minOf(head.size, 4)))) return true
  if (head.toString(Charsets.UTF_8).trimStart('\uFEFF', ' ', '\t', '\r', '\n').startsWith("<")) return false
  return displayName(context, uri)?.endsWith(".csv", ignoreCase = true) == true ||
    context.contentResolver.getType(uri) in CSV_TYPES
}

private val CSV_TYPES = setOf("text/csv", "text/comma-separated-values")
