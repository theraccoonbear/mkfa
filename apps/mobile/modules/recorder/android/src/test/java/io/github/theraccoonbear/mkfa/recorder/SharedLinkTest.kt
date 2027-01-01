package io.github.theraccoonbear.mkfa.recorder

import org.junit.Assert.assertEquals
import org.junit.Test

/** All links are made up. */
class SharedLinkTest {
  /** The same as in shared-place.test.ts of packages/core. */
  @Test
  fun `only an address of Google Maps is one`() {
    val cases = mapOf(
      "https://maps.app.goo.gl/AbCdEf123456?g_st=ac" to "https://maps.app.goo.gl/AbCdEf123456",
      "https://goo.gl/maps/AbC" to "https://goo.gl/maps/AbC",
      "https://maps.google.com/?cid=1" to "https://maps.google.com/?cid=1",
      "https://www.google.co.uk/maps/place/X" to "https://www.google.co.uk/maps/place/X",
      "HTTPS://WWW.GOOGLE.COM/maps?q=x" to "HTTPS://WWW.GOOGLE.COM/maps?q=x",
      "https://www.google.com/search?q=maps" to null,
      "https://www.google.com/mapsx" to null,
      "https://goo.gl/other" to null,
      "https://maps.app.goo.gl.example.org/x" to null,
      "https://example.org/https://maps.app.goo.gl/x" to null,
    )
    assertEquals(cases, cases.mapValues { (text) -> mapsLink(text) })
  }

  @Test
  fun `the link is found anywhere in the text`() {
    val link = "https://maps.app.goo.gl/AbC"
    for (text in listOf("Example Bakery\n(608) 555-0100\n$link", "$link\r\nx", "Bakery:$link.", "(https://example.org $link)")) {
      assertEquals(text, link, mapsLink(text))
    }
    assertEquals(null, mapsLink(""))
    assertEquals(null, mapsLink("Example Bakery"))
  }

  @Test
  fun `every part of a share is kept once`() {
    assertEquals("Example Bakery\nlink", sharedText("Example Bakery", null, "link"))
    assertEquals("Example Bakery\nlink", sharedText(null, " ", "Example Bakery\nlink"))
    assertEquals("Example Bakery\nlink", sharedText("Example Bakery", "Example Bakery", "Example Bakery\nlink"))
    assertEquals("", sharedText(null, null, null))
  }
}
