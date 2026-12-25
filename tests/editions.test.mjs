/** T01、T04、T05、T08 · 同一期的图文、原声与不同类型足迹必须能独立恢复。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { editions, editionTracks, useIssueIndex } from '../src/data/editions.ts'
import { editionCopy } from '../src/features/editionCopy.ts'
import { popCatalog } from '../src/data/pop.ts'
import { clearVisits, recordVisit, useVisits } from '../src/data/visits.ts'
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

test('T08 · 同名图文分别去重，重复读不刷新，最多保留三十条有效足迹', () => {
  clearVisits()
  recordVisit('photo', 'tram')
  recordVisit('article', 'tram')
  recordVisit('photo', 'tram')
  const rows = useVisits.getState()
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['photo', 'article'],
  )
  recordVisit('photo', 'tram')
  recordVisit('photo', '../bad')
  assert.equal(useVisits.getState(), rows)
  for (let i = 0; i < 35; i++) recordVisit('photo', 'photo-' + i)
  assert.equal(useVisits.getState().length, 30)
  assert.equal(useVisits.getState().at(-1).id, 'photo-5')
  clearVisits()
  assert.deepEqual(useVisits.getState(), [])
})
