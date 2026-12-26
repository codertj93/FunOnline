/** T01、T04、T05、T08 · 同一期的图文、原声与不同类型足迹必须能独立恢复。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { editions, editionTracks, useIssueIndex } from '../src/data/editions.ts'
import { editionCopy } from '../src/features/editionCopy.ts'
import { popCatalog } from '../src/data/pop.ts'
import { registerHooks } from 'node:module'
import { readingList } from '../src/features/news/model.ts'

test('T01 T04 T05 · 封面的图片、正文和原声一一对应，换期不改队列', () => {
  // 目录直接引用原生媒体模块，纯规则测试只核对两段静态目录中的标识。
  const source = readFileSync('src/data/catalog.ts', 'utf8')
  const [photos, articles] = source.split('export const articles =')
  const keys = (part) =>
    [...part.matchAll(/["']?\bid["']?\s*:\s*["']([\w-]+)["']/g)].map(
      (m) => m[1],
    )
  const articleIds = keys(articles.split('const samples')[0])
  assert.equal(editions.length, editionCopy.covers.length)
  const before = [...editionTracks]
  const recommended = readingList(
    articleIds.map((id) => ({ id, channel: '' })),
    0,
  )
  editions.forEach(({ photo, article, track }, index) => {
    assert.ok(keys(photos).includes(photo), photo)
    assert.equal(recommended[index].id, article)
    assert.equal(editionTracks[index], track)
    useIssueIndex.setState(index, true)
    assert.equal(useIssueIndex.getState(), index)
  })
  assert.deepEqual(editionTracks, before)
  assert.deepEqual(
    [...editionTracks].sort(),
    popCatalog.map((t) => t.id).sort(),
  )
  useIssueIndex.setState(0, true)
})

const prefs = new Map()
globalThis.historyPrefs = {
  value: key => prefs.get(key),
  persist: (key, raw) => prefs.set(key, raw),
}
registerHooks({
  resolve(name, context, next) {
    if (['@/data/visits', '@/data/rss', '@/data/rules'].includes(name)) {
      return { shortCircuit: true, url: new URL('../src/' + name.slice(2) + '.ts', import.meta.url).href }
    }
    if (name === '@/platform/diagnostics') return {
      shortCircuit: true, url: new URL('../src/platform/diagnostics.ts', import.meta.url).href,
    }
    if (name === '@/data/library') return {
      shortCircuit: true, url: 'data:text/javascript,export const {value,persist}=globalThis.historyPrefs',
    }
    return next(name, context)
  },
})
const { clearRecentHistory, recordVisit, recordListen, useRecents } = await import('../src/data/visits.ts')

test('T08 · 同名图文分别去重，重复读不刷新，最多保留三十条有效足迹', () => {
  clearRecentHistory()
  recordVisit('photo', 'tram')
  recordVisit('article', 'tram')
  recordVisit('photo', 'tram')
  const rows = useRecents.getState().visits
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['photo', 'article'],
  )
  recordVisit('photo', 'tram')
  recordVisit('photo', '../bad')
  assert.equal(useRecents.getState().visits, rows)
  for (let i = 0; i < 35; i++) recordVisit('photo', 'photo-' + i)
  assert.equal(useRecents.getState().visits.length, 30)
  assert.equal(useRecents.getState().visits.at(-1).id, 'photo-5')
  clearRecentHistory()
  assert.deepEqual(useRecents.getState().visits, [])
})

test('P1 · 联网图文与本机随笔沿用目录 ID 契约，非法标识不记入', () => {
  clearRecentHistory()
  for (const id of ['live_bing_20261226_abc', 'live_ifanr_a', 'note_42_x', 'x'.repeat(96), 'x'.repeat(97), '../bad']) {
    recordVisit(id.startsWith('live_bing') ? 'photo' : 'article', id)
  }
  assert.deepEqual(useRecents.getState().visits.map(row => row.id),
    ['x'.repeat(96), 'note_42_x', 'live_ifanr_a', 'live_bing_20261226_abc'])
})

test('P1 · 重启恢复换批后的图文和收听，不复制随笔、设备路径或播放链接', async () => {
  clearRecentHistory()
  const photo = { id: 'live_picsum_7', title: '夜幕', isLive: true, imageUrl: 'https://picsum.photos/id/7/600' }
  const article = { id: 'live_sspai_x', title: '阅读', body: '摘要&lt;a href="x"&gt;查看全文&lt;/a&gt;', isLive: true }
  recordVisit('photo', photo.id, photo)
  recordVisit('article', article.id, article)
  recordVisit('article', 'note_a', { id: 'note_a', body: '私有随笔', coverUri: 'file:///private' })
  for (let i = 0; i < 35; i++) recordListen({ id: 'local_' + i, uri: 'file:///private' })
  recordListen({ id: 'live_audius_abc', audiusId: 'abc', title: '曲目', isRemote: true,
    streamUrl: 'https://example.com/stream', coverUrl: 'https://example.com/a?token=secret' })
  recordListen({ id: 'local_30' })
  assert.doesNotMatch(prefs.get('recentHistory'), /私有随笔|file:|stream|secret|href/)
  const cold = await import('../src/data/visits.ts?cold')
  const restored = cold.useRecents.getState()
  assert.equal(restored.visits[1].article.body, '摘要')
  assert.equal(restored.visits[2].photo.title, '夜幕')
  assert.equal(restored.songs.length, 30)
  assert.equal(restored.songs[0].id, 'local_30')
  assert.equal(restored.songs[1].track.audiusId, 'abc')
  cold.forgetRecent('track', 'local_30')
  cold.forgetRecent('article', 'note_a')
  assert.equal(cold.useRecents.getState().visits.length, 2)
  assert.equal(cold.useRecents.getState().songs.length, 29)
  assert.equal(cold.clearRecentHistory(), true)
  const reopen = await import('../src/data/visits.ts?reopen')
  assert.deepEqual(reopen.useRecents.getState(), { visits: [], songs: [] })
})

test('P1 · 非法行、重复行和写入失败不会污染可见列表', async () => {
  prefs.set('recentHistory', JSON.stringify({ version: 1, visits: [null, { kind: 'article', id: '../x' },
    { kind: 'photo', id: 'x' }, { kind: 'photo', id: 'x' }], songs: ['bad', { id: 'a' }] }))
  const damaged = await import('../src/data/visits.ts?damaged')
  assert.deepEqual(damaged.useRecents.getState(), { visits: [{ kind: 'photo', id: 'x' }], songs: [{ id: 'a' }] })
  const existing = useRecents.getState()
  const original = prefs.set
  try {
    prefs.set = () => { throw Error('磁盘满') }
    assert.equal(clearRecentHistory(), false)
    assert.equal(recordVisit('article', 'new'), false)
    assert.equal(useRecents.getState(), existing)
  } finally {
    prefs.set = original
  }
})
