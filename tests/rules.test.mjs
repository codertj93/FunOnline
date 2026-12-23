import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advance,
  nextHistory,
  term,
  validFeedback,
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
