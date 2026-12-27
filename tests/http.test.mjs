/**
 * 统一 HTTP 网络层单元测试（src/data/http.ts）
 *
 * 覆盖 HTTPS 安全校验、超时中断、外部 AbortSignal 主动取消（E07）、
 * 瞬断退避重试、4xx/取消不重试、JSON 解析异常、文本读取与协议标识稳定（E22）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'

const {
  HttpError,
  httpGet,
  httpGetJson,
  httpGetText,
  isSafeHttpsUrl,
} = await import('../src/data/http.ts')

test('HTTP-01 · isSafeHttpsUrl 仅放行不含凭据的 HTTPS 地址', () => {
  assert.equal(isSafeHttpsUrl('https://api.audius.co/v1/tracks/trending'), true)
  assert.equal(isSafeHttpsUrl('http://example.com/a.json'), false)
  assert.equal(isSafeHttpsUrl('https://user:secret@example.com/a.json'), false)
  assert.equal(isSafeHttpsUrl('javascript:alert(1)'), false)
  assert.equal(isSafeHttpsUrl('not-a-url'), false)
})

test('HTTP-02 · httpGet 拒绝非安全协议且不触发底层 fetch', async () => {
  let called = 0
  await assert.rejects(
    () =>
      httpGet('http://example.com/feed.xml', {
        fetchImpl: async () => {
          called++
          return new Response('ok')
        },
      }),
    (err) => err instanceof HttpError && err.code === 'unsafe_url',
  )
  assert.equal(called, 0)
})

test('HTTP-03 · httpGet 对 503 与网络瞬断按 retries 自动退避重试并成功', async () => {
  let attempts = 0
  const res = await httpGet('https://example.com/flaky', {
    retries: 2,
    retryDelayMs: 5,
    fetchImpl: async () => {
      attempts++
      if (attempts === 1) throw new TypeError('socket hang up')
      if (attempts === 2) return new Response('busy', { status: 503 })
      return new Response('ok', { status: 200 })
    },
  })
  assert.equal(attempts, 3)
  assert.equal(await res.text(), 'ok')
})

test('HTTP-04 · httpGet 对 404 客户端错误绝不重试', async () => {
  let attempts = 0
  await assert.rejects(
    () =>
      httpGet('https://example.com/missing', {
        retries: 2,
        retryDelayMs: 5,
        fetchImpl: async () => {
          attempts++
          return new Response('not found', { status: 404 })
        },
      }),
    (err) => err instanceof HttpError && err.code === 'http' && err.status === 404,
  )
  assert.equal(attempts, 1)
})

test('HTTP-05 · httpGet 超过 timeoutMs 主动中止并抛出 HttpError(timeout)', async () => {
  await assert.rejects(
    () =>
      httpGet('https://example.com/slow', {
        timeoutMs: 25,
        fetchImpl: (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'))
            })
          }),
      }),
    (err) => err instanceof HttpError && err.code === 'timeout',
  )
})

test('HTTP-06 · httpGetJson 正确解析对象并对坏 JSON 抛出 HttpError(parse)', async () => {
  const data = await httpGetJson('https://example.com/data.json', {
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: true, count: 3 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  })
  assert.deepEqual(data, { ok: true, count: 3 })

  await assert.rejects(
    () =>
      httpGetJson('https://example.com/bad.json', {
        fetchImpl: async () => new Response('{broken', { status: 200 }),
      }),
    (err) => err instanceof HttpError && err.code === 'parse',
  )
})

test('HTTP-07 · httpGetText 透传 Accept 与稳定协议 User-Agent 请求头并返回文本内容（E22）', async () => {
  let seenHeaders = null
  const text = await httpGetText('https://example.com/feed.xml', {
    fetchImpl: async (_url, init) => {
      seenHeaders = init?.headers
      return new Response('<rss></rss>', { status: 200 })
    },
  })
  assert.equal(text, '<rss></rss>')
  assert.match(String(seenHeaders?.Accept), /application\/rss\+xml/)
  assert.equal(seenHeaders?.['User-Agent'], 'FunOnline/1.0')
})

test('HTTP-08 · E07 外部 AbortSignal 预取消与请求中取消均立即抛出 canceled 且绝不重试', async () => {
  // 1. 预取消：零底层调用
  const preAborted = new AbortController()
  preAborted.abort()
  let preCalls = 0
  await assert.rejects(
    () =>
      httpGet('https://example.com/pre-cancel', {
        retries: 2,
        signal: preAborted.signal,
        fetchImpl: async () => {
          preCalls++
          return new Response('ok')
        },
      }),
    (err) => err instanceof HttpError && err.code === 'canceled',
  )
  assert.equal(preCalls, 0)

  // 2. 请求中取消：立即中止且不触发 retries
  const active = new AbortController()
  let activeCalls = 0
  let signalAbortedInsideFetch = false
  const pending = httpGet('https://example.com/in-flight', {
    retries: 3,
    retryDelayMs: 5,
    timeoutMs: 5000,
    signal: active.signal,
    fetchImpl: (_url, init) => {
      activeCalls++
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          signalAbortedInsideFetch = true
          reject(new DOMException('Aborted', 'AbortError'))
        })
      })
    },
  })
  active.abort()
  await assert.rejects(
    () => pending,
    (err) => err instanceof HttpError && err.code === 'canceled',
  )
  assert.equal(signalAbortedInsideFetch, true)
  assert.equal(activeCalls, 1)
})

test('HTTP-09 · E07 退避等待期间收到外部取消信号立即中止，不再发起重试请求', async () => {
  const controller = new AbortController()
  let attempts = 0
  const pending = httpGet('https://example.com/retry-cancel', {
    retries: 2,
    retryDelayMs: 500,
    signal: controller.signal,
    fetchImpl: async () => {
      attempts++
      // 首次返回 503 进入退避等待，随即触发外部取消
      setTimeout(() => controller.abort(), 15)
      return new Response('busy', { status: 503 })
    },
  })
  const start = Date.now()
  await assert.rejects(
    () => pending,
    (err) => err instanceof HttpError && err.code === 'canceled',
  )
  const elapsed = Date.now() - start
  assert.equal(attempts, 1)
  assert.ok(elapsed < 300, `expected immediate cancel during backoff, got ${elapsed}ms`)
})

test('E07 · 不响应中止的慢体、慢响应和异常大载荷均有界退出', async () => {
  const url = 'https://example.com/read'
  for (const fetchImpl of [
    async () => new Promise(() => {}),
    async () => ({ ok: true, text: () => new Promise(() => {}) }),
  ]) {
    await assert.rejects(httpGetText(url, { timeoutMs: 12, fetchImpl }), { code: 'timeout' })
  }
  await assert.rejects(httpGetJson(url, {
    fetchImpl: async () => new Response('{}', { headers: { 'Content-Length': '9000000' } }),
  }), { code: 'parse' })
})
