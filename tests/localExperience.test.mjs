/** T07–T11：覆盖撤稿、检索顺序与无个人数据的诊断边界。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { searchFavorites } from '../src/data/favoriteSearch.ts'
import { diagnostics, recordFault } from '../src/platform/diagnostics.ts'

test('P1 · 失效项保留删除入口，筛选结果只用可见标题，队列保持收藏顺序', () => {
  const entries = [{id:'b'}, {id:'missing'}, {id:'a'}]
  const catalog = [{id:'a', title:'夜色 A', pic:1}, {id:'b', title:'夜色 B', pic:0}]
  assert.deepEqual(searchFavorites(entries,catalog,'').rows,entries)
  assert.deepEqual(searchFavorites(entries,catalog,' ').ids,['b','a'])
  assert.deepEqual(searchFavorites(entries,catalog,' Ｂ ').rows,[entries[0]])
  assert.deepEqual(searchFavorites(entries,[],'夜色').rows,[])
})

test('P2 · 未知诊断字段一律丢弃，同类故障合并', () => {
  recordFault('sensitive-input')
  recordFault('photoWrite')
  recordFault('photoWrite')
  assert.equal(diagnostics(),'photoWrite × 2')
})
