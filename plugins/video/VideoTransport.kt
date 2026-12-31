/** 放映专用传输层。仅共享连接和短期路由状态，鉴权头、Range 与请求生命周期仍属于媒体源。 */
package expo.modules.video

import android.content.Context
import android.content.pm.ApplicationInfo
import android.net.ConnectivityManager
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import okhttp3.Call
import okhttp3.Connection
import okhttp3.ConnectionPool
import okhttp3.Dns
import okhttp3.EventListener
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import java.io.IOException
import java.net.ConnectException
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ProtocolException
import java.net.Proxy
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException
import kotlin.random.Random

/** 非零偏移返回整文件时阻止 Media3 从头下载并丢弃前缀。允许合法的文件尾短读。 */
internal object VideoRange {
  private val request = Regex("bytes=(\\d+)-(\\d*)")
  private val response = Regex("bytes (\\d+)-(\\d+)/(\\d+|\\*)", RegexOption.IGNORE_CASE)

  /** 跳转、中断和 416 留给 HTTP 层与提取器处理，不能误判为损坏分片。 */
  fun valid(range: String?, code: Int, contentRange: String?): Boolean {
    val requested = range?.let(request::matchEntire) ?: return true
    val start = requested.groupValues[1].toLongOrNull() ?: return false
    if (code == 200) return start == 0L
    if (code != 206) return true
    val fields = contentRange?.let(response::matchEntire)?.groupValues ?: return false
    val end = fields[2].toLongOrNull() ?: return false
    val total = fields[3].toLongOrNull()
    val limit = requested.groupValues[2].toLongOrNull()
    return fields[1].toLongOrNull() == start && end >= start &&
      (fields[3] == "*" || (total != null && end < total)) &&
      (limit == null || end == limit || (end < limit && total == end + 1))
  }
}

/** 只有同一网络同一主机的 IPv6 超时才触发临时重排，保留全部系统解析结果和 NAT64。 */
private class VideoRoutes(context: Context) : Dns {
  private val connectivity = context.getSystemService(ConnectivityManager::class.java)
  private val failures = LinkedHashMap<Pair<Long, String>, Long>()

  fun network(): Long? = connectivity?.activeNetwork?.networkHandle

  @Synchronized
  fun timeout(network: Long, host: String) {
    failures[network to host] = SystemClock.elapsedRealtime() + 120_000L
    if (failures.size > 64) failures.remove(failures.keys.first())
  }

  override fun lookup(hostname: String): List<InetAddress> {
    val id = network() ?: return Dns.SYSTEM.lookup(hostname)
    val addresses = Dns.SYSTEM.lookup(hostname)
    val until = synchronized(this) { failures[id to hostname] } ?: return addresses
    if (until <= SystemClock.elapsedRealtime()) return addresses
    return addresses.sortedBy { it !is Inet4Address }
  }
}

/** 网络诊断只在可调试包记录时长、协议、状态码和字节数，不记录域名、地址或请求头。 */
private class VideoEvents(private val routes: VideoRoutes, private val debug: Boolean) : EventListener() {
  private val start = SystemClock.elapsedRealtime()
  private var network: Long? = null
  private var connected = false
  private var host: String? = null

  private fun trace(event: String) {
    if (debug) Log.d("FunVideo", "request=${System.identityHashCode(this)} ms=${SystemClock.elapsedRealtime() - start} $event")
  }

  override fun dnsStart(call: Call, domainName: String) {
    host = domainName
    trace("dnsStart")
  }
  override fun dnsEnd(call: Call, domainName: String, inetAddressList: List<InetAddress>) = trace("dnsEnd")
  override fun connectStart(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy) {
    network = routes.network()
    connected = true
    trace("connect v6=${inetSocketAddress.address is Inet6Address}")
  }
  override fun secureConnectStart(call: Call) = trace("tlsStart")
  override fun connectionAcquired(call: Call, connection: Connection) = trace("acquired reused=${!connected} protocol=${connection.protocol()}")
  override fun responseHeadersEnd(call: Call, response: Response) = trace("headers code=${response.code}")
  override fun responseBodyEnd(call: Call, byteCount: Long) = trace("bytes=$byteCount")
  override fun callFailed(call: Call, ioe: IOException) = trace("failure=${ioe.javaClass.simpleName}")

  override fun connectFailed(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy, protocol: Protocol?, ioe: IOException) {
    val id = network ?: return
    if (proxy.type() == Proxy.Type.DIRECT && ioe is SocketTimeoutException &&
      inetSocketAddress.address is Inet6Address && !call.isCanceled() && id == routes.network()) {
      // 优先使用 dnsStart 捕获的原始域名（含 302 跳转后的目标主机），避免 hostString 返回 IPv6 字面量导致查表失配。
      routes.timeout(id, host ?: call.request().url.host)
    }
  }
}

/** 播放器切片和换源复用连接池，不共享图片、接口或音频客户端。 */
internal object VideoTransport {
  private var shared: OkHttpClient? = null

  @Synchronized
  fun client(context: Context): OkHttpClient {
    shared?.let { return it }
    val routes = VideoRoutes(context.applicationContext)
    val debug = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    return OkHttpClient.Builder()
      .connectionPool(ConnectionPool(8, 3, TimeUnit.MINUTES))
      .connectTimeout(4, TimeUnit.SECONDS)
      .readTimeout(8, TimeUnit.SECONDS)
      .followSslRedirects(false)
      .dns(routes)
      .eventListenerFactory { VideoEvents(routes, debug) }
      .addNetworkInterceptor { chain ->
        val request = chain.request()
        if (!request.url.isHttps || request.url.username.isNotEmpty() || request.url.password.isNotEmpty()) {
          throw ProtocolException("视频请求地址不符合传输策略")
        }
        val response = chain.proceed(request)
        if (!VideoRange.valid(request.header("Range"), response.code, response.header("Content-Range"))) {
          response.close()
          throw ProtocolException("视频分段响应与请求范围不符")
        }
        response
      }.build().also { shared = it }
  }
}

/** 原生层最多执行 1 次快速重试（防单分片死等 30s+）；超时即刻排除坏轨或交还 JS 终态收口。 */
@OptIn(UnstableApi::class)
internal class VideoRetryPolicy : DefaultLoadErrorHandlingPolicy(1) {
  override fun getFallbackSelectionFor(
    options: LoadErrorHandlingPolicy.FallbackOptions,
    info: LoadErrorHandlingPolicy.LoadErrorInfo
  ): LoadErrorHandlingPolicy.FallbackSelection? {
    // 若存在其他可用 HLS 清晰度轨道，首次超时即刻降档排除慢轨，避免反复空等。
    if (info.errorCount >= 1 && options.isFallbackAvailable(LoadErrorHandlingPolicy.FALLBACK_TYPE_TRACK) &&
      generateSequence<Throwable>(info.exception) { it.cause }.take(8).any {
        it is SocketTimeoutException || it is ConnectException || it is UnknownHostException
      }) {
      return LoadErrorHandlingPolicy.FallbackSelection(LoadErrorHandlingPolicy.FALLBACK_TYPE_TRACK, 15_000L)
    }
    return super.getFallbackSelectionFor(options, info)
  }

  override fun getRetryDelayMsFor(info: LoadErrorHandlingPolicy.LoadErrorInfo): Long {
    if (info.errorCount > 1 || super.getRetryDelayMsFor(info) == C.TIME_UNSET) return C.TIME_UNSET
    val causes = generateSequence<Throwable>(info.exception) { it.cause }.take(8).toList()
    if (causes.any { it is SSLException || it is ProtocolException }) return C.TIME_UNSET
    val code = causes.filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()?.responseCode
    if (code != null && code !in setOf(408, 500, 502, 503, 504)) return C.TIME_UNSET
    return 250L + Random.nextLong(100)
  }
}

/** 每次换源重新创建计数器，旧连接迟到的数据不能延长下一轮起播预算。 */
@OptIn(UnstableApi::class)
internal class VideoTransfer : androidx.media3.datasource.TransferListener {
  private val received = java.util.concurrent.atomic.AtomicLong()
  val bytes: Long get() = received.get()

  // 清单、音轨和分片会多次打开连接，按媒体源累计，不能在单次传输边界清零。
  override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
  override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
  override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit

  override fun onBytesTransferred(
    source: DataSource,
    dataSpec: DataSpec,
    isNetwork: Boolean,
    bytesTransferred: Int
  ) {
    if (isNetwork && bytesTransferred > 0) received.addAndGet(bytesTransferred.toLong())
  }
}
