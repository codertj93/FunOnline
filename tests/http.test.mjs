/**
 * 统一 HTTP 网络层单元测试（src/data/http.ts）
 *
 * 覆盖 HTTPS 安全校验、超时中断、瞬断退避重试、4xx 不重试、JSON 解析异常与文本读取。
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

test('HTTP-07 · httpGetText 透传 Accept 请求头并返回文本内容', async () => {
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
