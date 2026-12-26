/**
 * 全站统一 HTTP 网络请求底层（src/data/http.ts）
 *
 * 工程与安全约束：
 * 1. 全量收敛客户端 GET 请求：强制仅允许 `https://` 协议且拒绝携带 URL 凭据；
 * 2. 采用 Hermes 兼容的 `AbortController + setTimeout` 超时控制（不依赖非标准 AbortSignal.timeout）；
 * 3. 内置可选的幂等 GET 瞬断重试（仅对网络错误、超时、429 与 5xx 退避重试，绝不重试 4xx 业务错误或主动取消）；
 * 4. 所有异常统一收敛为结构化 `HttpError`，便于上层降级与测试断言。
 */

export type HttpErrorCode =
  | 'unsafe_url'
  | 'timeout'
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
  /** 自定义请求头 */
  headers?: Record<string, string>
  /** 自定义 fetch 实现（便于单元测试注入桩函数） */
  fetchImpl?: typeof fetch
}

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
  if (err.code === 'network' || err.code === 'timeout') return true
  if (err.code === 'http' && err.status !== undefined) {
    return err.status === 429 || err.status >= 500
  }
  return false
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchOnce(
  url: string,
  timeoutMs: number,
  headers: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    })
    if (!res.ok) {
      throw new HttpError('http', url, `HTTP ${res.status}`, res.status)
    }
    return res
  } catch (err) {
    if (err instanceof HttpError) throw err
    if (timedOut) {
      throw new HttpError('timeout', url, `Request timed out after ${timeoutMs}ms`)
    }
    throw new HttpError(
      'network',
      url,
      err instanceof Error ? err.message : 'Network request failed',
    )
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 执行带超时、HTTPS 校验与可选瞬断重试的 GET 请求。
 */
export async function httpGet(
  url: string,
  options?: HttpRequestOptions,
): Promise<Response> {
  if (!isSafeHttpsUrl(url)) {
    throw new HttpError('unsafe_url', url, 'Only safe HTTPS URLs are permitted')
  }
  const timeoutMs = options?.timeoutMs ?? 7000
  const retries = Math.max(0, Math.min(3, Math.floor(options?.retries ?? 0)))
  const retryDelayMs = options?.retryDelayMs ?? 280
  const fetchImpl = options?.fetchImpl ?? fetch
  const headers = { ...DEFAULT_HEADERS, ...options?.headers }

  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchOnce(url, timeoutMs, headers, fetchImpl)
    } catch (err) {
      lastError = err
      if (attempt < retries && isRetryable(err)) {
        await sleep(retryDelayMs * (attempt + 1))
        continue
      }
      throw err
    }
  }
  throw lastError
}

/** 发起 HTTPS GET 并解析为 JSON；解析失败抛出 HttpError('parse')。 */
export async function httpGetJson(
  url: string,
  options?: HttpRequestOptions,
): Promise<unknown> {
  const res = await httpGet(url, {
    ...options,
    headers: { Accept: 'application/json', ...options?.headers },
  })
  try {
    return await res.json()
  } catch (err) {
    throw new HttpError(
      'parse',
      url,
      err instanceof Error ? err.message : 'Invalid JSON response',
    )
  }
}

/** 发起 HTTPS GET 并读取 UTF-8 文本响应（适用于 RSS/Atom 与公开更新页）。 */
export async function httpGetText(
  url: string,
  options?: HttpRequestOptions,
): Promise<string> {
  const res = await httpGet(url, {
    ...options,
    headers: {
      Accept:
        'application/rss+xml, application/xml, text/xml;q=0.9, text/html;q=0.8, */*;q=0.7',
      ...options?.headers,
    },
  })
  return res.text()
}
