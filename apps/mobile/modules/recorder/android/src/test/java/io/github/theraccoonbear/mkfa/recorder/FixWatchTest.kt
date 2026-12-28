package io.github.theraccoonbear.mkfa.recorder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FixWatchTest {
  private val watch = FixWatch(Moment(1000, 1000))

  private fun awake(time: Long) = Moment(time, time)

  @Test
  fun `fixes a second apart are nothing to note`() {
    (1..10).forEach {
      assertEquals(emptyList<Any>(), watch.fix(awake(1000L + it * 1000), it * 1000L, stored = true))
      assertNull(watch.check(awake(1999L + it * 1000)))
    }
  }

  @Test
  fun `a gap begins once, after 5 s, and ends with the next fix`() {
    watch.fix(awake(2000), 77, stored = true)
    assertEquals(5000L, watch.remaining(awake(2000)))
    assertNull(watch.check(awake(6999)))
    assertEquals(1L, watch.remaining(awake(6999)))
    assertEquals(
      EventKind.NO_FIX to mapOf("lastFix" to 77L, "length" to 5000L, "slept" to 0L),
      watch.check(awake(7000)),
    )
    assertNull(watch.check(awake(20_000)))
    assertNull(watch.remaining(awake(20_000)))
    assertEquals(
      listOf(EventKind.FIXES_BACK to mapOf("lastFix" to 77L, "length" to 30_000L, "slept" to 0L)),
      watch.fix(awake(32_000), 107, stored = true),
    )
    assertEquals(5000L, watch.remaining(awake(32_000)))
  }

  @Test
  fun `a segment that waits for its first fix has a gap without a last one`() {
    assertEquals(
      EventKind.NO_FIX to mapOf("lastFix" to null, "length" to 5000L, "slept" to 0L),
      watch.check(awake(6000)),
    )
  }

  @Test
  fun `after a sleep the fix itself shows the gap, and how long the processor slept`() {
    watch.fix(awake(2000), 77, stored = true)
    val gap = mapOf("lastFix" to 77L, "length" to 60_000L, "slept" to 59_000L)
    assertEquals(
      listOf(EventKind.NO_FIX to gap, EventKind.FIXES_BACK to gap),
      watch.fix(Moment(62_000, 3000), 137, stored = true),
    )
  }

  @Test
  fun `fixes that could not be stored are counted until one is`() {
    fun fix(time: Long, stored: Boolean, lost: Int = 0) = watch.fix(awake(time), time, stored, lost)
    assertEquals(listOf(EventKind.STORAGE_FAILED to emptyMap<String, Any?>()), fix(2000, false))
    assertEquals(emptyList<Any>(), fix(3000, false))
    assertEquals(emptyList<Any>(), fix(4000, false))
    assertEquals(listOf(EventKind.STORAGE_WORKS to mapOf("late" to 3, "lost" to 0)), fix(5000, true))
    assertEquals(emptyList<Any>(), fix(6000, true))
    assertEquals(listOf(EventKind.STORAGE_FAILED to emptyMap<String, Any?>()), fix(7000, false))
    fix(8000, false)
    // One of the two had no room while it waited.
    assertEquals(listOf(EventKind.STORAGE_WORKS to mapOf("late" to 1, "lost" to 1)), fix(9000, true, lost = 1))
  }

  /** The values are those in Android's reference of ApplicationExitInfo and PowerManager. */
  @Test
  fun `codes of the system get their names`() {
    assertEquals(
      listOf("unknown", "signaled", "lowMemory", "userRequested", "packageUpdated", "code 99"),
      listOf(0, 2, 3, 10, 16, 99).map(::exitReason),
    )
    assertEquals(
      listOf("noChange", "allDisabledWhenScreenOff", "throttleRequestsWhenScreenOff", "code 5"),
      listOf(0, 2, 4, 5).map(::locationMode),
    )
  }

  /** A new field has to be added here too, after a look at whether it could tell a place. */
  @Test
  fun `no kind of event has a field for a position`() {
    assertEquals(
      setOf(
        "late", "lost", "lastFix", "length", "slept", "satellites", "power", "powerSave", "locationMode",
        "doze", "lightDoze", "screenOn", "reason", "status", "endedAt", "source",
      ),
      EventKind.entries.flatMap { it.fields.toList() }.toSet(),
    )
  }
}
