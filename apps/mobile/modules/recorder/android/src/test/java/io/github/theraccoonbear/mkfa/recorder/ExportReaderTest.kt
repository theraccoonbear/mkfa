package io.github.theraccoonbear.mkfa.recorder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Archives are written by the Java library; all content is made up. */
class ExportReaderTest {
  private fun archive(vararg files: Pair<String, String>): ByteArray {
    val bytes = ByteArrayOutputStream()
    ZipOutputStream(bytes).use { zip ->
      for ((name, text) in files) {
        zip.putNextEntry(ZipEntry(name).apply { time = 1_767_268_800_000 })
        zip.write(text.toByteArray())
      }
    }
    return bytes.toByteArray()
  }

  private fun read(bytes: ByteArray, limits: ExportLimits = ExportLimits()) =
    readExport(bytes.inputStream(), "Lakes.csv", limits)

  private fun fault(bytes: ByteArray, limits: ExportLimits = ExportLimits()) =
    assertThrows(ExportFault::class.java) { read(bytes, limits) }.key

  private val export = archive(
    "Takeout/archive_browser.html" to "<html>",
    "Takeout/Gespeichert/Möchte hin.csv" to "Titel,Notiz,URL\n",
    "Takeout/Saved/Lakes.CSV" to "é",
  )

  @Test
  fun `the CSV files of an archive are read, whatever their folder is called`() {
    val files = read(export)
    assertEquals(listOf("Möchte hin" to "Titel,Notiz,URL\n", "Lakes" to "é"), files.map { it.name to it.text })
    assertEquals(listOf(1_767_268_800_000, 1_767_268_800_000), files.map { it.time })
  }

  @Test
  fun `a file that is no archive is read as it is`() {
    val file = read("Title,URL\n".toByteArray()).single()
    assertEquals("Lakes" to "Title,URL\n", file.name to file.text)
    assertEquals(null, file.time)
    assertEquals("", read(ByteArray(0)).single().text)
    assertEquals(0, read(archive()).size)
  }

  @Test
  fun `an archive that is cut off anywhere is damaged`() {
    for (length in 4 until export.size) {
      assertEquals("$length of ${export.size}", "damaged", fault(export.copyOf(length)))
    }
  }

  @Test
  fun `an archive over a limit is refused`() {
    assertEquals("large", fault(export, ExportLimits(files = 2)))
    assertEquals("large", fault(export, ExportLimits(text = 10)))
    val zeros = archive("photo.jpg" to "0".repeat(1_000_000))
    assertEquals("large", fault(zeros, ExportLimits(unpacked = 900_000)))
    assertEquals(0, read(zeros, ExportLimits(unpacked = 1_000_000)).size)
    assertEquals("large", fault("a".repeat(11).toByteArray(), ExportLimits(text = 10)))
  }
}
