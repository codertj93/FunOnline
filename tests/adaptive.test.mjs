/** T01–07/T11：不依赖模拟器，验证窗口边界、折痕与锚点。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { regions, grid, clearance, restoreRow, project, isRootTabPath, isNestedSubRoute } from '../src/ui/adaptive.ts'

test('T11 · compact bottom tab bar shows only on the five root tabs and hides on pushed sub-screens', () => {
  for (const root of ['/', '/news', '/cinema', '/music', '/library', '/news/', '/cinema/']) {
    assert.equal(isRootTabPath(root), true, root)
  }
  for (const sub of [
    '/gallery',
    '/search',
    '/category/自然',
    '/video/sample_video_horizon',
    '/news/channels',
    '/news/compose',
    '/news/article/sound',
    '/music/playlist/night',
    '/library/favorites',
    '/library/article/sound',
    '/library/storage',
    '/library/feedback',
    '/library/privacy',
    '/library/scenarios',
  ]) {
    assert.equal(isRootTabPath(sub), false, sub)
    assert.equal(isNestedSubRoute(['(tabs)', '(wall)'], sub), true, sub)
  }
  assert.equal(isNestedSubRoute(['(tabs)', '(wall)'], '/'), false)
  assert.equal(isNestedSubRoute(['(tabs)', 'cinema'], '/cinema'), false)
  assert.equal(isNestedSubRoute(['(tabs)', '(wall)', 'search'], '/'), true)
  assert.equal(isNestedSubRoute(['(tabs)', 'news', 'article', '[id]'], '/news'), true)
})

test('T11 · keyboard and measured dock never double count the bottom inset', () => {
  assert.equal(clearance(34, 172, true), 188)
  assert.equal(clearance(34, 0, true), 50)
  assert.equal(clearance(34, 0, false), 16)
})
test('T01 · narrow window, font scaling and grid thresholds', () => {
  for (const [w,n] of [[320,2],[359,2],[360,2],[599,2],[600,3],[601,3],[839,3],[840,3],[841,3]])
    assert.equal(grid(w,1),n)
  assert.equal(grid(320,2),1)
  assert.equal(grid(600,2),2)
})
test('T11 · folding geometry follows the actual surface and rejects stale events', () => {
  const d={width:800,height:600,x:380,y:0,w:20,h:600}
  assert.deepEqual(regions(800,600,d),{axis:'vertical',before:380,after:400,gap:20})
  assert.equal(regions(600,800,d),null)
  assert.equal(regions(800,600,{...d,x:-20}),null)
  assert.equal(regions(800,600,{...d,x:0,y:300,w:800,h:0}).axis,'horizontal')
  assert.equal(regions(800,600,null),null)
})
test('T01 · retain the same item when grouping changes, clamp removed anchors', () => {
  assert.equal(restoreRow([['a','b','c'],['d','e','f']],'c',1),0)
  assert.equal(restoreRow([['a'],['b']],'gone',8),1)
  assert.equal(restoreRow([],'gone',8),-1)
})
test('T03 · normalized pan survives resizing within zoom limits', () => {
  assert.equal(project(100,400,800,2),200)
  assert.equal(project(-1000,400,320,2),-160)
  assert.equal(project(50,0,800,2),0)
  assert.equal(project(50,400,800,1),0)
})

test('T01 T03 · 十轮开合跨越列数与大字断点，锚点与归一化焦点保持', () => {
  const ids = Array.from({length: 15}, (_, i) => String(i))
  let width = 390, pan = 78
  for (let round = 0; round < 10; round++) {
    for (const next of [299,300,320,359,360,361,439,440,441,599,600,601,839,840,841,390]) {
      pan = project(pan, width, next, 2)
      assert.ok(Math.abs(pan / next - 0.2) < 1e-9)
      width = next
      for (const scale of [1,1.59,1.6,2]) {
        const n = grid(width,scale)
        const groups = Array.from({length: Math.ceil(ids.length/n)}, (_,i) => ids.slice(i*n,i*n+n))
        for (const id of ids) assert.ok(groups[restoreRow(groups,id,0)].includes(id))
      }
    }
  }
})
