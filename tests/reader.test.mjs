/** V5 · N1 12–14、T04/T11：分段内容串栏、直达链接错位、损坏偏好与缩放边界回归。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readingList, readPrefs, sectionNumber, clampSize } from '../src/features/news/model.ts'

const rows = ['sound', 'light', 'groove', 'tram', 'leaf', 'arch', 'other'].map(id => ({
  id, channel: id === 'sound' ? '科技' : '设计',
}))
test('N1 · 分段与导航共享稿序，频道过滤后可见集合不会变大', () => {
  const ids = (section, channel) => readingList(rows, section, channel).map(row => row.id)
  assert.deepEqual(ids(0).slice(0,4), ['tram','light','leaf','groove'])
  assert.deepEqual(ids(1), ['light','tram','leaf','arch'])
  assert.deepEqual(ids(2), ['groove','sound','other'])
  assert.deepEqual(ids(1, '科技'), [])
  assert.deepEqual(ids(0, '科技'), ['sound'])
  assert.equal(new Set(ids(0)).size, rows.length)
  assert.equal(rows[0].id, 'sound')
  assert.deepEqual(readingList([], 1), [])
})
test('N1 · 路由参数只接受已知分段，不使用宽松数值转换', () => {
  assert.equal(sectionNumber('2', 3), 2)
  for (const input of ['1.5','3', '1e0', '-1', ['1'], null, undefined, ' 1']) {
    assert.equal(sectionNumber(input, 3), 0)
  }
})
test('N1 · 恢复阅读设置时拒绝损坏、越界或外部注入的主题', () => {
  assert.deepEqual(readPrefs('{"version":1,"theme":"night","size":21}'), {theme:'night',size:21})
  for (const bad of ['x','[]','null',undefined,'{"version":1,"theme":"constructor","size":16}','{"version":2,"theme":"night","size":17}','{"version":1,"theme":"warm","size":999}']) {
    assert.deepEqual(readPrefs(bad), {theme:'white', size:18})
  }
  assert.equal(clampSize(-1),16)
  assert.equal(clampSize(30),24)
  assert.equal(clampSize(NaN),18)
})

test('T04 · 列表和翻篇跳过撤稿，受影响的频道可以为空', () => {
  const visible = readingList([...rows, { id: 'offline', channel: '应用' }], 0, undefined, 'sound')
  assert.deepEqual(visible.slice(3, 5).map(row => row.id), ['groove', 'offline'])
  assert.deepEqual(readingList(rows, 0, '科技', 'sound'), [])
  assert.equal(readingList(rows, 0, '科技').length, 1)
})
