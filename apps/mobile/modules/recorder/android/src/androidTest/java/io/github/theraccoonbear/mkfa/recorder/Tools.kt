package io.github.theraccoonbear.mkfa.recorder

import android.app.Activity
import android.content.ClipData
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.database.MatrixCursor
import android.graphics.Rect
import android.location.Location
import android.location.LocationManager
import android.location.provider.ProviderProperties
import android.net.Uri
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.OpenableColumns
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
    // Stays after this process ends, or the emulator's own positions would come through. One that
    // is there is kept: to replace it ends a request for one position without an answer.
    try {
      manager.setTestProviderEnabled(LocationManager.GPS_PROVIDER, true)
    } catch (_: IllegalArgumentException) {
      manager.addTestProvider(LocationManager.GPS_PROVIDER, properties)
      manager.setTestProviderEnabled(LocationManager.GPS_PROVIDER, true)
    }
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

private const val GPX = "application/gpx+xml"

/** Offers one file to the app as other apps do, as a stream without a size. */
class OfferedFile : ContentProvider(), ContentProvider.PipeDataWriter<String> {
  override fun onCreate() = true

  override fun getType(uri: Uri) = type

  override fun openFile(uri: Uri, mode: String) =
    openPipeHelper(uri, type, null, path, this)

  override fun writeDataToPipe(
    output: ParcelFileDescriptor, uri: Uri, mimeType: String, opts: Bundle?, args: String?,
  ) {
    // The app closes the pipe early when the file is too large for it.
    runCatching { ParcelFileDescriptor.AutoCloseOutputStream(output).use { File(args!!).inputStream().copyTo(it) } }
  }

  override fun query(
    uri: Uri, projection: Array<String>?, selection: String?, selectionArgs: Array<String>?, sortOrder: String?,
  ): Cursor = MatrixCursor(arrayOf(OpenableColumns.DISPLAY_NAME)).apply { addRow(arrayOf(path?.let { File(it).name })) }

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun update(
    uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?,
  ) = 0

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?) = 0

  companion object {
    @Volatile var path: String? = null
    @Volatile var type = GPX
  }
}

/** Another app in the share sheet: keeps what it is given in its own files. */
class Receiver : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    val uri = checkNotNull(intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java))
    val part = File(filesDir, "part")
    contentResolver.openInputStream(uri)!!.use { from -> part.outputStream().use { from.copyTo(it) } }
    File(filesDir, "address").writeText("$uri")
    part.renameTo(File(filesDir, "received.gpx"))
    finish()
  }
}

/**
 * Opens a file with the app, or shares it, and waits for a text. With "tap",
 * taps that and waits for the text "then". Reports how many ms each took.
 */
class Offer {
  @Test
  fun offer() {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    OfferedFile.path = arguments.getString("file")!!
    OfferedFile.type = arguments.getString("type") ?: GPX
    val uri = Uri.parse("content://${instrumentation.context.packageName}.offered/1")
    val intent = when (arguments.getString("share")) {
      null -> Intent(Intent.ACTION_VIEW).setDataAndType(uri, OfferedFile.type)
      else -> Intent(Intent.ACTION_SEND).setType(OfferedFile.type)
        .putExtra(Intent.EXTRA_STREAM, uri)
        .apply { clipData = ClipData.newRawUri(null, uri) }
    }
    // Only the filters of the manifest make the app a receiver: no activity is named.
    intent.setPackage(instrumentation.context.packageName.removeSuffix(".recorder.test"))
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    var since = SystemClock.uptimeMillis()
    val took = Bundle()
    instrumentation.context.startActivity(intent)
    Screen().await(Regex(arguments.getString("text")!!), tap = false)
    took.putString("shown", "${SystemClock.uptimeMillis() - since}")
    arguments.getString("tap")?.let {
      Screen().await(Regex(it), tap = true)
      since = SystemClock.uptimeMillis()
      Screen().await(Regex(arguments.getString("then")!!), tap = false)
      took.putString("then", "${SystemClock.uptimeMillis() - since}")
    }
    instrumentation.addResults(took)
  }
}

/**
 * Shares a text with the app, or opens Android's share sheet with it. Then taps one text after the
 * other, separated by "|" in "taps", and waits for the text "then".
 */
class ShareText {
  @Test
  fun share() {
    val context = InstrumentationRegistry.getInstrumentation().context
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, arguments.getString("share"))
    // Without the sheet only the filters of the manifest make the app a receiver, as in Offer.
    val intent = if (arguments.getString("sheet") != null) Intent.createChooser(send, null)
    else send.setPackage(context.packageName.removeSuffix(".recorder.test"))
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    arguments.getString("taps")?.split("|")?.forEach { Screen().await(Regex(it), tap = true) }
    Screen().await(Regex(arguments.getString("then")!!), tap = false)
  }
}

/**
 * Waits until a text is on the screen, and taps it when told to. With "readable" it also has to
 * have a size and be in view, which the tree of views does not ask of it, and its left, top, right
 * and bottom edge on the screen are reported. With "last" it is the last such text: the tree also
 * has the screens that lie under the one in view, and has them first.
 */
class Screen {
  @Test
  fun find() {
    await(Regex(arguments.getString("text")!!), arguments.getString("tap") != null)
    // The end of this test also ends the other parts of its package, such as Receiver.
    arguments.getString("stay")?.let { Thread.sleep(it.toLong()) }
  }

  fun await(text: Regex, tap: Boolean) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val automation = instrumentation.uiAutomation
    val readable = arguments.getString("readable") != null
    val last = arguments.getString("last") != null
    val until = SystemClock.uptimeMillis() + 30_000
    while (SystemClock.uptimeMillis() < until) {
      val root = automation.rootInActiveWindow
      val node = root?.let { if (last) searchAll(it, text).lastOrNull() else search(it, text) }
      if (node != null && (!readable || isReadable(node)) && (!tap || tap(node))) {
        if (readable) {
          val bounds = Rect().also(node::getBoundsInScreen)
          instrumentation.addResults(Bundle().apply { putString("bounds", bounds.flattenToString()) })
        }
        return
      }
      // On a slow machine the system's own dialog about itself can cover the app.
      if (root != null && search(root, Regex(".* isn.t responding")) != null) {
        search(root, Regex("Wait"))?.let(::tap)
      }
      Thread.sleep(300)
    }
    val seen = automation.rootInActiveWindow?.let(::texts)
    fail("no $text on the screen, only $seen")
  }

  private fun isReadable(node: AccessibilityNodeInfo): Boolean {
    val bounds = Rect().also(node::getBoundsInScreen)
    return node.isVisibleToUser && !bounds.isEmpty
  }

  private fun label(node: AccessibilityNodeInfo) = (node.text ?: node.contentDescription)?.toString()

  private fun children(node: AccessibilityNodeInfo) =
    (0 until node.childCount).mapNotNull(node::getChild)

  private fun search(node: AccessibilityNodeInfo, text: Regex): AccessibilityNodeInfo? =
    if (label(node)?.let(text::matches) == true) node
    else children(node).firstNotNullOfOrNull { search(it, text) }

  private fun searchAll(node: AccessibilityNodeInfo, text: Regex): List<AccessibilityNodeInfo> =
    listOf(node).filter { label(it)?.let(text::matches) == true } + children(node).flatMap { searchAll(it, text) }

  private fun texts(node: AccessibilityNodeInfo): List<String> =
    listOfNotNull(label(node)) + children(node).flatMap(::texts)

  private tailrec fun tap(node: AccessibilityNodeInfo): Boolean {
    if (node.isClickable) return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    return tap(node.parent ?: return false)
  }
}
