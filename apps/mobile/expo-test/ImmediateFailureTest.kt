// From expo/expo#56040 (MIT), copied into Expo's own tests by build-apk.sh (#161).
package expo.modules.fetch

import io.mockk.mockk
import io.mockk.verifyOrder
import okhttp3.Dispatcher
import okhttp3.OkHttpClient
import org.junit.Test
import java.io.IOException
import java.net.URL
import java.util.concurrent.AbstractExecutorService
import java.util.concurrent.TimeUnit

class ImmediateFailureTest {
  /** A response drops a failure that comes before its start, and then `fetch` never settles. */
  @Test
  fun `the response starts before a request that fails immediately`() {
    val response = mockk<NativeResponse>(relaxed = true)
    val client = OkHttpClient.Builder()
      .dispatcher(Dispatcher(SameThreadExecutor()))
      .addInterceptor { throw IOException("no network") }
      .build()

    NativeRequest(mockk(relaxed = true), response)
      .start(client, URL("https://example.test/"), NativeRequestInit(), null)

    verifyOrder {
      response.onStarted()
      response.onFailure(any(), any())
    }
  }

  /** Makes the race certain: the request has failed when `enqueue` returns. */
  private class SameThreadExecutor : AbstractExecutorService() {
    override fun execute(command: Runnable) = command.run()
    override fun shutdown() = Unit
    override fun shutdownNow(): List<Runnable> = emptyList()
    override fun isShutdown() = false
    override fun isTerminated() = false
    override fun awaitTermination(timeout: Long, unit: TimeUnit) = true
  }
}
