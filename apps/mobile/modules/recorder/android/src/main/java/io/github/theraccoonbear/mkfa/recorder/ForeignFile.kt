package io.github.theraccoonbear.mkfa.recorder

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import java.io.ByteArrayOutputStream

private const val BUFFER_BYTES = 1 shl 16

/**
 * The text of a file that another app offers, or null when it has more than
 * [limit] bytes. The size that the other app names is not relied on, and its
 * file may be a stream without a size. Bytes that are not UTF-8 become U+FFFD.
 */
fun readForeignText(context: Context, uri: Uri, limit: Int): String? {
  require(uri.scheme == ContentResolver.SCHEME_CONTENT) { "not a content URI" }
  val bytes = ByteArrayOutputStream()
  try {
    checkNotNull(context.contentResolver.openInputStream(uri)) { "no stream" }.use { input ->
      val buffer = ByteArray(BUFFER_BYTES)
      while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        if (bytes.size() + count > limit) return null
        bytes.write(buffer, 0, count)
      }
    }
    return bytes.toString("UTF-8")
  } catch (e: OutOfMemoryError) {
    // More than this device can take, which is all that matters to the caller.
    return null
  }
}
