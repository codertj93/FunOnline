/** V5 · N1 12–14、T04/T11、PV01：分段内容串栏、直达链接错位、纸色四态解析与 v1→v2 迁移回归。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  readingList,
  readPrefs,
  readPrefsWithMeta,
  resolveReaderTheme,
  sectionNumber,
  clampSize,
} from '../src/features/news/model.ts'

const rows = ['sound', 'light', 'groove', 'tram', 'leaf', 'arch', 'other'].map(id => ({
  id, channel: id === 'sound' ? '科技' : '设计',
}))

test('N1 · 分段与导航共享稿序，频道过滤后可见集合不会变大', () => {
  const ids = (section, channel) => readingList(rows, section, channel).map(row => row.id)
  assert.deepEqual(ids(0).slice(0, 4), ['tram', 'light', 'leaf', 'groove'])
  assert.deepEqual(ids(1), ['light', 'tram', 'leaf', 'arch'])
  assert.deepEqual(ids(2), ['groove', 'sound', 'other'])
  assert.deepEqual(ids(1, '科技'), [])
  assert.deepEqual(ids(0, '科技'), ['sound'])
  assert.equal(new Set(ids(0)).size, rows.length)
  assert.equal(rows[0].id, 'sound')
  assert.deepEqual(readingList([], 1), [])
})

test('N1 · 路由参数只接受已知分段，不使用宽松数值转换', () => {
  assert.equal(sectionNumber('2', 3), 2)
  for (const input of ['1.5', '3', '1e0', '-1', ['1'], null, undefined, ' 1']) {
    assert.equal(sectionNumber(input, 3), 0)
  }
})

test('PV01 · resolveReaderTheme：默认跟随系统深浅，手动素白/暖纸/夜读始终优先于 appDark', () => {
  // 浅色 App 下
  assert.equal(resolveReaderTheme('auto', false), 'white')
  assert.equal(resolveReaderTheme('white', false), 'white')
  assert.equal(resolveReaderTheme('warm', false), 'warm')
  assert.equal(resolveReaderTheme('night', false), 'night')
  // 深色 App 下：auto 跟随夜读，手选素白/暖纸/夜读均不被覆盖
  assert.equal(resolveReaderTheme('auto', true), 'night')
  assert.equal(resolveReaderTheme('white', true), 'white')
  assert.equal(resolveReaderTheme('warm', true), 'warm')
  assert.equal(resolveReaderTheme('night', true), 'night')
})

test('PV01 / N1 · 偏好解析兼容 v2 四态、v1 平滑迁移与损坏回落', () => {
  // v2 全四态原样恢复
  for (const theme of ['auto', 'white', 'warm', 'night']) {
    assert.deepEqual(readPrefs(JSON.stringify({ version: 2, theme, size: 20 })), {
      theme,
      size: 20,
    })
    assert.deepEqual(
      readPrefsWithMeta(JSON.stringify({ version: 2, theme, size: 20 })),
      { theme, size: 20, migratedFromLegacyWhite: false },
    )
  }

  // v1 white 按原有效表现平滑迁为 auto，并标记迁移说明
  assert.deepEqual(readPrefs('{"version":1,"theme":"white","size":19}'), {
    theme: 'auto',
    size: 19,
  })
  assert.deepEqual(readPrefsWithMeta('{"version":1,"theme":"white","size":19}'), {
    theme: 'auto',
    size: 19,
    migratedFromLegacyWhite: true,
  })

  // v1 warm / night 保持明确手选，不触发迁移提示
  assert.deepEqual(readPrefsWithMeta('{"version":1,"theme":"warm","size":20}'), {
    theme: 'warm',
    size: 20,
    migratedFromLegacyWhite: false,
  })
  assert.deepEqual(readPrefsWithMeta('{"version":1,"theme":"night","size":21}'), {
    theme: 'night',
    size: 21,
    migratedFromLegacyWhite: false,
  })

  // 损坏、越界、未知版本或外部注入一律安全回落 { theme: 'auto', size: 18 }
  for (const bad of [
    'x',
    '[]',
    'null',
    undefined,
    '{"version":1,"theme":"constructor","size":16}',
    '{"version":1,"theme":"auto","size":18}',
    '{"version":2,"theme":"constructor","size":16}',
    '{"version":3,"theme":"night","size":17}',
    '{"version":2,"theme":"warm","size":999}',
    '{"version":2,"theme":"white","size":18.5}',
    '{"version":2,"theme":"white","size":18,"pad":"' + 'a'.repeat(260) + '"}',
  ]) {
    assert.deepEqual(readPrefs(bad), { theme: 'auto', size: 18 })
    assert.deepEqual(readPrefsWithMeta(bad), {
      theme: 'auto',
      size: 18,
      migratedFromLegacyWhite: false,
    })
  }

  assert.equal(clampSize(-1), 16)
  assert.equal(clampSize(30), 24)
  assert.equal(clampSize(NaN), 18)
})

test('T04 · 列表和翻篇跳过撤稿，受影响的频道可以为空', () => {
  const visible = readingList([...rows, { id: 'offline', channel: '应用' }], 0, undefined, 'sound')
  assert.deepEqual(visible.slice(3, 5).map(row => row.id), ['groove', 'offline'])
  assert.deepEqual(readingList(rows, 0, '科技', 'sound'), [])
  assert.equal(readingList(rows, 0, '科技').length, 1)
})
