/**
 * 全站统一 HTTP 网络请求底层（src/data/http.ts）
 *
 * 工程与安全约束：
 * 1. 全量收敛客户端 GET 请求：强制仅允许 `https://` 协议且拒绝携带 URL 凭据；
 * 2. 采用 Hermes 兼容的 `AbortController + setTimeout` 超时控制（不依赖非标准 AbortSignal.timeout），
 *    同时支持外部 `signal` 主动取消（E07），取消时立即中止请求与退避等待且绝不重试；
 * 3. 内置可选的幂等 GET 瞬断重试（仅对网络错误、超时、429 与 5xx 退避重试，绝不重试 4xx 业务错误或主动取消）；
 * 4. 所有异常统一收敛为结构化 `HttpError`，便于上层降级与测试断言。
 */

export type HttpErrorCode =
  | 'unsafe_url'
  | 'timeout'
  | 'canceled'
  | 'network'
  | 'http'
  | 'parse'

export class HttpError extends Error {
  readonly code: HttpErrorCode
  readonly status?: number
  readonly url: string

  constructor(code: HttpErrorCode, url: string, message: string, status?: number) {
    super(message)
    this.name = 'HttpError'
    this.code = code
    this.url = url
    this.status = status
  }
}

export type HttpRequestOptions = {
  /** 单次请求超时毫秒数（默认 7000ms） */
  timeoutMs?: number
  /** 瞬断重试次数（默认 0；幂等 GET 可设为 1） */
  retries?: number
  /** 重试退避基础毫秒数（默认 280ms） */
  retryDelayMs?: number
  /** 外部主动取消信号（E07）：触发后立即中止请求与重试，抛出 HttpError('canceled') */
  signal?: AbortSignal
  /** 自定义请求头 */
  headers?: Record<string, string>
  /** 自定义 fetch 实现（便于单元测试注入桩函数） */
  fetchImpl?: typeof fetch
}

/**
 * 协议级客户端标识（E22）：
 * 与客户端应用发布版本及构建号刻意解耦，保持上游开放接口（RSS / Audius / 更新页）
 * 可稳定识别且不携带设备型号、系统版本或任何用户/账号敏感信息。
 */
const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent': 'FunOnline/1.0',
}

/** 校验目标地址是否为安全 HTTPS URL（拒绝明文 HTTP 与内嵌凭据）。 */
export function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

function isRetryable(err: unknown): boolean {
  if (!(err instanceof HttpError)) return false
  if (err.code === 'canceled') return false
  if (err.code === 'network' || err.code === 'timeout') return true
  if (err.code === 'http' && err.status !== undefined) {
    return err.status === 429 || err.status >= 500
  }
  return false
}

/** 可响应外部取消信号的退避等待，取消后立即清理定时器并抛出 canceled。 */
function sleep(ms: number, url: string, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new HttpError('canceled', url, 'Request canceled'))
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(new HttpError('canceled', url, 'Request canceled'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function fetchOnce<T>(
  consume: (response: Response) => Promise<T>,
  url: string,
  timeoutMs: number,
  headers: Record<string, string>,
  fetchImpl: typeof fetch,
  externalSignal?: AbortSignal,
): Promise<T> {
  if (externalSignal?.aborted) {
    throw new HttpError('canceled', url, 'Request canceled')
  }
  const controller = new AbortController()
  // 部分原生实现和慢响应体不会随 abort 立即结束，预算须独立结算并覆盖读取阶段。
  let stop: (error: HttpError) => void
  const stopped = new Promise<never>((_, reject) => { stop = reject })
  const abort = (code: 'timeout' | 'canceled') => {
    stop(new HttpError(code, url, code))
    controller.abort()
  }
  const onExternalAbort = () => abort('canceled')
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true })
  const timer = setTimeout(() => abort('timeout'), timeoutMs)
  try {
    const res = await Promise.race([
      fetchImpl(url, { method: 'GET', headers, signal: controller.signal }),
      stopped,
    ])
    if (!res.ok) throw new HttpError('http', url, `HTTP ${res.status}`, res.status)
    return await Promise.race([consume(res), stopped])
  } catch (err) {
    if (err instanceof HttpError) throw err
    throw new HttpError('network', url, 'Network request failed')
  } finally {
    clearTimeout(timer)
    externalSignal?.removeEventListener('abort', onExternalAbort)
  }
}

/**
 * 执行带超时、HTTPS 校验、外部取消信号与可选瞬断重试的 GET 请求。
 */
async function request<T>(
  url: string,
  options: HttpRequestOptions | undefined,
  consume: (response: Response) => Promise<T>,
): Promise<T> {
  if (!isSafeHttpsUrl(url)) {
    throw new HttpError('unsafe_url', url, 'Only safe HTTPS URLs are permitted')
  }
  const signal = options?.signal
  if (signal?.aborted) {
    throw new HttpError('canceled', url, 'Request canceled')
  }
  const timeoutMs = options?.timeoutMs ?? 7000
  const retries = Math.max(0, Math.min(3, Math.floor(options?.retries ?? 0)))
  const retryDelayMs = options?.retryDelayMs ?? 280
  const fetchImpl = options?.fetchImpl ?? fetch
  const headers = { ...DEFAULT_HEADERS, ...options?.headers }

  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchOnce(consume, url, timeoutMs, headers, fetchImpl, signal)
    } catch (err) {
      lastError = err
      if (attempt < retries && isRetryable(err)) {
        await sleep(retryDelayMs * (attempt + 1), url, signal)
        continue
      }
      throw err
    }
  }
  throw lastError
}

/** 只获取响应头，调用方自管原始响应体的消费。 */
export function httpGet(url: string, options?: HttpRequestOptions): Promise<Response> {
  return request(url, options, async response => response)
}

/** 原生网络栈可能预先缓冲响应，此处拦截超大声明和解码文本，限制后续解析开销。 */
async function readBody(url: string, response: Response): Promise<string> {
  const limit = 4 * 1024 * 1024
  if (Number(response.headers?.get('content-length')) > limit) {
    throw new HttpError('parse', url, 'Response too large')
  }
  const text = await response.text()
  if (text.length > limit) throw new HttpError('parse', url, 'Response too large')
  return text
}

/** 在同一单次请求预算内读取 JSON，格式错误不重试。 */
export function httpGetJson(url: string, options?: HttpRequestOptions): Promise<unknown> {
  return request(url, {
    ...options,
    headers: { Accept: 'application/json', ...options?.headers },
  }, async response => {
    const text = await readBody(url, response)
    try {
      return JSON.parse(text) as unknown
    } catch {
      throw new HttpError('parse', url, 'Invalid JSON response')
    }
  })
}

/** 在同一单次请求预算内读取 RSS、Atom 与公开更新页。 */
export function httpGetText(url: string, options?: HttpRequestOptions): Promise<string> {
  return request(url, {
    ...options,
    headers: {
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, text/html;q=0.8, */*;q=0.7',
      ...options?.headers,
    },
  }, response => readBody(url, response))
}
