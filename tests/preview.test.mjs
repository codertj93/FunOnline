/** W3 · T03/T11：区分缩放平移、明确下拉与取消，避免误退出。 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { shouldDismiss, focalOffset } from '../src/features/wallpapers/geometry.ts'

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

test('W3 · 路由参数异常时只显示已知作品，不跳到其他图片', async () => {
  const { previewItems } = await import('../src/features/wallpapers/geometry.ts')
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
