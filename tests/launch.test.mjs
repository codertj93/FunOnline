/** T11 · 防止开屏退化为闪现、徽标偏移、文字重叠或减少动态时继续缩放。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { launchFrame, launchLayout, LAUNCH_MS } from '../src/ui/launchMotion.ts'

test('T11 · 390 基准冷启动保持原生中心和尺寸，刊头、落款在放大前退场', () => {
  const layout = launchLayout(390, 844, 34)
  assert.equal(layout.size, 230)
  assert.ok(layout.showFooter && layout.showTitle)
  const frame = ms => launchFrame(ms, layout.zoom)
  assert.equal(frame(0).scale, 1)
  assert.equal(frame(600).scale, 1)
  assert.equal(frame(600).copy, 1)
  assert.equal(frame(760).scale, 0.92)
  assert.equal(frame(760).copy, 0)
  assert.equal(frame(940).opacity, 1)
  assert.equal(frame(LAUNCH_MS).scale, layout.zoom)
  assert.equal(frame(1350).opacity, 0)
  assert.equal(LAUNCH_MS, 1350)
})

test('T11 · 横屏、小窗与平板缩放有界，退场不反弹或重新遮住首页', () => {
  assert.equal(launchLayout(844, 390, 21).showFooter, false)
  assert.equal(launchLayout(580, 240, 0).showTitle, false)
  for (const [w, h] of [[320, 568], [844, 390], [1024, 1366], [390, 844]]) {
    const { zoom } = launchLayout(w, h, 34)
    let previous = launchFrame(760, zoom)
    for (let ms = 761; ms <= LAUNCH_MS + 50; ms++) {
      const next = launchFrame(ms, zoom)
      assert.ok(next.scale >= previous.scale && next.scale <= 16)
      assert.ok(next.opacity <= previous.opacity && next.opacity >= 0)
      assert.equal(next.copy, 0)
      previous = next
    }
  }
})

test('T11 · 放大中段等速，首尾缓进缓出，淡出期间不突然停住', () => {
  const scale = ms => launchFrame(ms, 10).scale
  const distance = ms => scale(ms + 40) - scale(ms)
  assert.ok(distance(760) < distance(920) / 5)
  assert.ok(Math.abs(distance(920) - distance(1110)) < 1e-8)
  assert.ok(distance(1230) > distance(1310))
  assert.ok(distance(1310) > 0 && distance(1310) < distance(920) / 5)
  assert.ok(Math.abs(scale(1055) - (10 + 0.92) / 2) < 1e-8)
})
