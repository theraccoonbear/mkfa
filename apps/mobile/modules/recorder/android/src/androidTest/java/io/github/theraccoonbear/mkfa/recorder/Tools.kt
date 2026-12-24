package io.github.theraccoonbear.mkfa.recorder

import android.content.Context
import android.location.Location
import android.location.LocationManager
import android.location.provider.ProviderProperties
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/*
 * Not tests of their own: apps/mobile/e2e runs these beside the app, to feed it
 * a track and to use its screen.
 */

private val arguments get() = InstrumentationRegistry.getArguments()

/** Puts the lines [from, to) of a CSV file into the GPS provider, one a second. */
class Feed {
  @Test
  fun feed() {
    val context = InstrumentationRegistry.getInstrumentation().context
    val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    val properties = ProviderProperties.Builder()
      .setHasAltitudeSupport(true)
      .setHasSpeedSupport(true)
      .setAccuracy(ProviderProperties.ACCURACY_FINE)
      .build()
    // Stays after this process ends, or the emulator's own positions would come through.
    manager.addTestProvider(LocationManager.GPS_PROVIDER, properties)
    manager.setTestProviderEnabled(LocationManager.GPS_PROVIDER, true)
    val from = arguments.getString("from")!!.toInt()
    val to = arguments.getString("to")!!.toInt()
    for (line in File(arguments.getString("track")!!).readLines().subList(from, to)) {
      manager.setTestProviderLocation(LocationManager.GPS_PROVIDER, parse(line))
      // Not less than the interval the recorder asks for, or the system drops fixes.
      Thread.sleep(1000)
    }
  }

  private fun parse(line: String): Location {
    val values = line.split(",").map { it.toDoubleOrNull() }
    return Location(LocationManager.GPS_PROVIDER).apply {
      elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
      time = values[0]!!.toLong()
      latitude = values[1]!!
      longitude = values[2]!!
      accuracy = values[3]!!.toFloat()
      values[4]?.let { altitude = it }
      values[5]?.let { verticalAccuracyMeters = it.toFloat() }
      values[6]?.let { speed = it.toFloat() }
      values[7]?.let { speedAccuracyMetersPerSecond = it.toFloat() }
    }
  }
}

/** Waits until a text is on the screen, and taps it when told to. */
class Screen {
  @Test
  fun find() {
    val automation = InstrumentationRegistry.getInstrumentation().uiAutomation
    val text = Regex(arguments.getString("text")!!)
    val until = SystemClock.uptimeMillis() + 30_000
    while (SystemClock.uptimeMillis() < until) {
      val root = automation.rootInActiveWindow
      val node = root?.let { search(it, text) }
      if (node != null && (arguments.getString("tap") == null || tap(node))) return
      // On a slow machine the system's own dialog about itself can cover the app.
      if (root != null && search(root, Regex(".* isn.t responding")) != null) {
        search(root, Regex("Wait"))?.let(::tap)
      }
      Thread.sleep(300)
    }
    val seen = automation.rootInActiveWindow?.let(::texts)
    fail("no $text on the screen, only $seen")
  }

  private fun label(node: AccessibilityNodeInfo) = (node.text ?: node.contentDescription)?.toString()

  private fun children(node: AccessibilityNodeInfo) =
    (0 until node.childCount).mapNotNull(node::getChild)

  private fun search(node: AccessibilityNodeInfo, text: Regex): AccessibilityNodeInfo? =
    if (label(node)?.let(text::matches) == true) node
    else children(node).firstNotNullOfOrNull { search(it, text) }

  private fun texts(node: AccessibilityNodeInfo): List<String> =
    listOfNotNull(label(node)) + children(node).flatMap(::texts)

  private tailrec fun tap(node: AccessibilityNodeInfo): Boolean {
    if (node.isClickable) return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    return tap(node.parent ?: return false)
  }
}
