import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advance,
  contentKey,
  idOrigin,
  nextHistory,
  term,
  validFeedback,
  validateFeedback,
  allowedURL,
  filtered,
  swipe,
} from '../src/data/rules.ts'

test('W1 · newest order is deterministic and preserves editorial source', () => {
  const rows = ['a', 'c', 'b'].map((id) => ({
    id,
    title: id,
    tags: ['山'],
    date: '2026-12-20',
  }))
  assert.deepEqual(
    filtered(rows, '山', '', true).map((x) => x.id),
    ['c', 'b', 'a'],
  )
  assert.equal(filtered(rows, '湖', '', false).length, 0)
  assert.equal(filtered(rows, '', 'A', false)[0].id, 'a')
  assert.equal(rows[0].id, 'a')
})
test('W2 · trim, code points, maximum and empty', () => {
  assert.equal(term('   '), '')
  assert.equal(term(' 雾 '), '雾')
  assert.ok(term('🌊'.repeat(40)))
  assert.equal(term('山'.repeat(41)), '')
})
test('W2 · recent ten normalized, moved to front', () => {
  let h = []
  for (let i = 0; i < 11; i++) h = nextHistory(h, 'Q' + i)
  assert.deepEqual(nextHistory(h, ' q5 '), [
    'q5',
    'Q10',
    'Q9',
    'Q8',
    'Q7',
    'Q6',
    'Q4',
    'Q3',
    'Q2',
    'Q1',
  ])
})
test('N1 · reject unknown hosts and protocols', () => {
  assert.ok(allowedURL('https://docs.expo.dev/'))
  for (const url of [
    'http://docs.expo.dev/',
    'javascript:alert(1)',
    'https://docs.expo.dev.evil.com',
    'https://docs.expo.dev@other.com',
    '//docs.expo.dev',
  ])
    assert.ok(!allowedURL(url))
})
test('N1 · diagonal swipe stays, horizontal flick and distance work', () => {
  assert.equal(swipe(115, 90, 1, 390), 0)
  assert.equal(swipe(-99, 5, 0.2, 390), 1)
  assert.equal(swipe(32, 5, 0.8, 390), -1)
})
const order = { index: 0, history: [], remaining: [] }
test('M2 · wrap around and manual override for repeat one', () => {
  assert.equal(advance(order, 3, 0, -1).index, 2)
  assert.equal(advance(order, 3, 1, 1, true).index, 0)
  assert.equal(advance(order, 3, 1, 1, false).index, 1)
  assert.equal(advance(order, 0, 1, 1).index, 0)
})
test('M2 · shuffled round without duplicates, back then forward', () => {
  let o = order
  const seen = new Set([0])
  for (let n = 1; n < 10; n++) {
    o = advance(o, 10, 2, 1, false, () => 0.3)
    seen.add(o.index)
  }
  assert.equal(seen.size, 10)
  const prev = advance(o, 10, 2, -1)
  assert.equal(prev.index, o.history.at(-1))
  assert.equal(advance(prev, 10, 2, 1).index, o.index)
})
test('P2 · feedback constraints', () => {
  assert.ok(validFeedback('文'.repeat(10), ''))
  assert.ok(validFeedback('文'.repeat(500), 'a@b.cn'))
  assert.ok(!validFeedback('文'.repeat(501), ''))
  assert.ok(!validFeedback('文'.repeat(9), ''))
  assert.ok(!validFeedback('文'.repeat(10), 'x@y'))
})

test('PV10 · 分字段反馈校验：短文本不误报邮箱，空邮箱合法，超长独立提示', () => {
  const shortOne = validateFeedback('好', '')
  assert.equal(shortOne.ok, false)
  assert.equal(shortOne.bodyError, 'tooShort')
  assert.equal(shortOne.remaining, 9)
  assert.equal(shortOne.emailError, false)

  const over = validateFeedback('字'.repeat(505), '')
  assert.equal(over.ok, false)
  assert.equal(over.bodyError, 'tooLong')
  assert.equal(over.overBy, 5)
  assert.equal(over.emailError, false)

  const badMail = validateFeedback('文'.repeat(12), 'not-an-email')
  assert.equal(badMail.ok, false)
  assert.equal(badMail.bodyError, null)
  assert.equal(badMail.emailError, true)

  const validEmptyMail = validateFeedback('文'.repeat(10), '   ')
  assert.equal(validEmptyMail.ok, true)
  assert.equal(validEmptyMail.emailError, false)
})

test('E19 · 异类同 ID 复合键隔离与前缀来源兼容', () => {
  assert.notEqual(contentKey('photos', 'tram'), contentKey('articles', 'tram'))
  assert.equal(idOrigin('live_bing_20261227_abc'), 'live')
  assert.equal(idOrigin('note_1234_abcd'), 'note')
  assert.equal(idOrigin('local_1234_abcd'), 'local')
  assert.equal(idOrigin('tram'), 'builtin')
})

test('E19/E20 · 旧 Audius 清洗键只读兼容，新键稳定且拒绝伪造来源', async () => {
  const { audiusTrackId, matchesStoredAudiusId } = await import('../src/data/rules.ts')
  assert.equal(matchesStoredAudiusId('live_audius_ab', 'a/b'), true)
  assert.notEqual(audiusTrackId('a/b'), 'live_audius_ab')
  assert.equal(matchesStoredAudiusId('live_audius_z', 'a/b'), false)
  assert.equal(matchesStoredAudiusId('local_ab', 'ab'), false)
  assert.equal(audiusTrackId('..'), undefined)
  assert.equal(audiusTrackId('\ud800'), undefined)
  assert.equal(audiusTrackId('a'.repeat(513)), undefined)
})
