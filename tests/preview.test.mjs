/** W3 · T03/T11/E13：预览手势阈值、焦点缩放、51–100+ 内部长序列与外部深链边界校验。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { shouldDismiss, focalOffset, panLimit, previewItems } from '../src/features/wallpapers/geometry.ts'

test('下拉退出需足够距离或方向明确的快速滑动', () => {
  assert.equal(shouldDismiss(20, 1300, 844), false)
  assert.equal(shouldDismiss(80, 200, 844), false)
  assert.equal(shouldDismiss(40, 900, 844), true)
  assert.equal(shouldDismiss(145, 0, 844), true)
  assert.equal(shouldDismiss(150, -600, 844), false)
  assert.equal(shouldDismiss(80, 0, 390), true)
})

test('390 宽度下捏合保留焦点，缩回原图时消除残留偏移', () => {
  assert.equal(focalOffset(390, 95, 0, 95, 2, 2), 100)
  assert.equal(focalOffset(390, 95, 0, 105, 2, 2), 110)
  assert.equal(focalOffset(390, 195, 110, 195, 1.5, 3), 165)
  assert.equal(focalOffset(390, 0, 0, 390, 2, 2), 195)
  assert.equal(Math.abs(focalOffset(390, 100, -50, 100, 0.5, 1)), 0)
})

test('W3 · 路由参数异常时只显示已知作品，不跳到其他图片', () => {
  const photos = Array.from({ length: 60 }, (_, i) => ({ id: String(i) }))
  assert.deepEqual(previewItems(photos, ['1', '2'], undefined), [])
  assert.deepEqual(previewItems(photos, 'unknown', '1,2'), [])
  assert.deepEqual(previewItems(photos, '1', ['1', '2']), [photos[1]])
  assert.deepEqual(previewItems(photos, '1', '2,1,2,x'), [photos[2], photos[1]])
  assert.deepEqual(previewItems(photos, '1', '2,3'), [photos[1]])
  assert.deepEqual(previewItems(photos, '1', 'x,'.repeat(4000)), [photos[1]])
  const many = photos.map(photo => photo.id).join(',')
  assert.equal(previewItems(photos, '0', many).length, 50)
  assert.deepEqual(previewItems(photos, '59', many), [photos[59]])
})

test('E13 · 内部来源快照完整支持 49/50/51/100 长收藏连续双向翻页（50↔51 无截断）', () => {
  const photos = Array.from({ length: 120 }, (_, i) => ({ id: `fav_${i}` }))

  for (const count of [49, 50, 51, 100]) {
    const internalIds = photos.slice(0, count).map((p) => p.id)
    const lastId = internalIds[count - 1]
    const seq = previewItems(photos, lastId, undefined, internalIds)
    assert.equal(seq.length, count)
    assert.equal(seq[0].id, 'fav_0')
    assert.equal(seq[count - 1].id, lastId)
  }

  // 51 项收藏中点开第 49/50/51 项均返回完整 51 项序列，支持 50↔51 双向无缝滑动
  const ids51 = photos.slice(0, 51).map((p) => p.id)
  for (const idx of [48, 49, 50]) {
    const seq = previewItems(photos, ids51[idx], undefined, ids51)
    assert.equal(seq.length, 51)
    assert.equal(seq[49].id, 'fav_49')
    assert.equal(seq[50].id, 'fav_50')
  }

  // 内部快照同样去重、剔除未知项，且目标不在快照内时安全回落单图
  const noisyInternal = ['fav_2', 'unknown_x', 'fav_2', 'fav_0', 'fav_1', 'fav_1']
  assert.deepEqual(
    previewItems(photos, 'fav_1', undefined, noisyInternal).map((p) => p.id),
    ['fav_2', 'fav_0', 'fav_1'],
  )
  assert.deepEqual(
    previewItems(photos, 'fav_9', undefined, ['fav_0', 'fav_1']).map((p) => p.id),
    ['fav_9'],
  )
})

test('E13 · 外部深链校验 4096/4097 字符边界并先去重再限制最多 50 项', () => {
  const photos = Array.from({ length: 80 }, (_, i) => ({ id: `p${i}` }))

  // 先去重再限制 50 项：60 个重复项加有效目标不会被挤出
  const duplicated = `${'p0,'.repeat(60)}p1`
  assert.deepEqual(
    previewItems(photos, 'p1', duplicated).map((p) => p.id),
    ['p0', 'p1'],
  )

  // 未知项在前同样不会挤出后续有效目录项
  const withUnknownPrefix = `${Array.from({ length: 55 }, (_, i) => `ghost_${i}`).join(',')},p2,p1`
  assert.deepEqual(
    previewItems(photos, 'p1', withUnknownPrefix).map((p) => p.id),
    ['p2', 'p1'],
  )

  // 恰好 4096 字符允许解析；4097 字符越界回落单图
  const padCount = Math.floor((4096 - 'p1'.length) / 'p0,'.length)
  const exact4096 = `${'p0,'.repeat(padCount)}${'x'.repeat(4096 - padCount * 3 - 3)},p1`
  assert.equal(exact4096.length, 4096)
  assert.deepEqual(
    previewItems(photos, 'p1', exact4096).map((p) => p.id),
    ['p0', 'p1'],
  )

  const over4097 = `${exact4096}z`
  assert.equal(over4097.length, 4097)
  assert.deepEqual(
    previewItems(photos, 'p1', over4097).map((p) => p.id),
    ['p1'],
  )
})

test('W1 · V5 壁纸首图、双列及末尾孤项都独占正确行宽，宽屏重排不丢图', async () => {
  const { galleryRows } = await import('../src/features/wallpapers/layout.ts')
  assert.deepEqual(galleryRows([], 2), [])
  assert.deepEqual(galleryRows([1,2], 2), [[1],[2]])
  assert.deepEqual(galleryRows([1,2,3,4], 2), [[1],[2,3],[4]])
  assert.deepEqual(galleryRows([1,2,3,4,5,6], 3), [[1],[2,3,4],[5,6]])
  assert.deepEqual(galleryRows([1,2,3], 1), [[1],[2],[3]])
})

test('W3 · 预览放大后的平移上限跟随图像实际尺寸，不能把整张图拖出屏幕', () => {
  assert.equal(panLimit(844,390,2),0)
  assert.equal(panLimit(844,390,3),163)
  assert.equal(panLimit(390,390,2),195)
})

test('W3 · 短拖、斜向未锁定不误切页，明确方向后区分下拉与分页', async () => {
  const { previewDragAxis } = await import('../src/features/wallpapers/geometry.ts')
  assert.equal(previewDragAxis(3, 4), 0)
  assert.equal(previewDragAxis(12, 13), 0)
  assert.equal(previewDragAxis(16, 32), 3)
  assert.equal(previewDragAxis(-32, 16), 1)
})
