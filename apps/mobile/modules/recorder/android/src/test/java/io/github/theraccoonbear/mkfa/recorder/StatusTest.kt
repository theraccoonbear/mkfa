package io.github.theraccoonbear.mkfa.recorder

import org.junit.Assert.assertEquals
import org.junit.Test

class StatusTest {
  private fun recording(vararg ends: Long?) =
    Recording(1, 0, null, ends.mapIndexed { i, end -> Segment(i + 1L, Cause.START, i * 100L, end) })

  @Test
  fun `without an unfinished recording the recorder is idle`() {
    assertEquals(Status.IDLE, statusOf(null, serviceActive = false))
    assertEquals(Status.IDLE, statusOf(null, serviceActive = true))
  }

  @Test
  fun `only a running segment with a live service counts as recording`() {
    assertEquals(Status.RECORDING, statusOf(recording(null), serviceActive = true))
    assertEquals(Status.RECORDING, statusOf(recording(50, null), serviceActive = true))
  }

  @Test
  fun `a running segment without a service was cut off`() {
    assertEquals(Status.INTERRUPTED, statusOf(recording(null), serviceActive = false))
    assertEquals(Status.INTERRUPTED, statusOf(recording(50, null), serviceActive = false))
  }

  @Test
  fun `a pause survives the end of the process`() {
    assertEquals(Status.PAUSED, statusOf(recording(50), serviceActive = false))
    assertEquals(Status.PAUSED, statusOf(recording(null, 150), serviceActive = false))
  }
}
