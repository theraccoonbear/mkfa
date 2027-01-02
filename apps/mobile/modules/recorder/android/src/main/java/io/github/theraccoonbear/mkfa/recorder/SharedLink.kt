package io.github.theraccoonbear.mkfa.recorder

private val LINK = Regex("""https?://[^\s<>"]+""", RegexOption.IGNORE_CASE)
private const val DOMAIN = """(?:com?\.[a-z]{2}|com|[a-z]{2})"""
/** As isGoogleMaps in packages/core, which has the same tests. */
private val GOOGLE_MAPS = Regex(
  """https?://(?:maps\.app\.goo\.gl/|goo\.gl/maps/|maps\.google\.$DOMAIN(?![^/?#])|""" +
    """(?:www\.)?google\.$DOMAIN/maps(?![^/?#])).*""",
  RegexOption.IGNORE_CASE,
)
private val SHORT = Regex("""https?://(?:maps\.app\.)?goo\.gl/.*""", RegexOption.IGNORE_CASE)

/**
 * The first link to Google Maps in a shared text, or null. All that is read on the phone before a
 * place is stored: the rest is for readSharedPlace in packages/core, which needs the app's
 * JavaScript. What follows "?" in a short link says how it was shared and not what it leads to.
 */
fun mapsLink(text: String): String? =
  LINK.findAll(text).map { it.value.trimEnd('.', ',', ';', ')') }.firstOrNull(GOOGLE_MAPS::matches)?.let {
    if (SHORT.matches(it)) it.substringBefore('?').substringBefore('#') else it
  }

/** All that came with a share, each part once: where the name is, is up to Google Maps. */
fun sharedText(vararg parts: String?): String {
  val different = parts.filterNotNull().filter { it.isNotBlank() }.distinct()
  return different.filter { part -> different.none { it != part && part in it } }.joinToString("\n")
}
