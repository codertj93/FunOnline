import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { shapes, paths } from '../src/ui/iconPaths.ts'

const files = (dir) =>
  readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.tsx'))
const read = (path) => readFileSync(path, 'utf8')
test('N1 M1 P1 P2 · internal routes resolve to screens', () => {
  const screens = files('src/app').map(
    (f) =>
      '/' +
      f
        .replace(/\([^/]+\)\//g, '')
        .replace(/(?:^|\/)index\.tsx$/, '')
        .replace(/\.tsx$/, ''),
  )
  const routes = files('src/features').flatMap((f) =>
    [
      ...read('src/features/' + f).matchAll(/['"](\/[a-zA-Z0-9/\[\]-]+)['"]/g),
    ].map((m) => m[1]),
  )
  assert.ok(routes.length >= 12)
  assert.deepEqual(
    routes.filter((r) => !screens.includes(r)),
    [],
  )
})
test('M2 · one shared Mini, queue and track markers are distinct', () => {
  const code = files('src')
    .map((f) => read('src/' + f))
    .join('\n')
  assert.equal(code.match(/<Mini\s*\/>/g)?.length, 1)
  assert.doesNotMatch(read('src/features/Section.tsx'), /<Mini/)
  assert.doesNotMatch(read('src/features/music/index.tsx'), /<QueueIcon size=/)
  assert.doesNotMatch(read('src/features/music/MiniPlayer.tsx'), /<QueueIcon size=/)
  assert.doesNotMatch(read('src/features/music/PlayerScreen.tsx'), /<QueueIcon size=/)
})
test('T11 · selected tabs and favorites use filled artwork, not tint alone', () => {
  for (const name of [
    'Landscape',
    'Journal',
    'RecordDisc',
    'MusicNotes',
    'Profile',
    'Heart',
  ]) {
    assert.ok(paths(name, true).ink)
    assert.notDeepEqual(paths(name, false), paths(name, true))
  }
  for (const [name, shape] of Object.entries(shapes)) {
    assert.ok(shape.line || shape.ink, name)
    for (const path of Object.values(shape))
      assert.doesNotMatch(path, /NaN|undefined|Infinity/)
  }
})

test('T11 · channels, library and queue have separate pictograms', () => {
  assert.match(read('src/app/(tabs)/_layout.tsx'), /Glyph: MusicNotes/)
  assert.match(read('src/features/news/index.tsx'), /icon=\{ChannelList\}/)
  assert.match(read('src/features/music/index.tsx'), /icon=\{QueueIcon\}/)
  assert.equal(new Set(['MusicNotes', 'List', 'Queue'].map(name => paths(name).line)).size, 3)
})

test('M2 T11 · 播放器队列在固定顶栏，切换模式留在播放控制区', () => {
  const player = read('src/features/music/PlayerScreen.tsx').split('export function Player()')[1]
  const [header, controls] = player.split('<ScrollView')
  assert.match(header, /icon=\{ChevronDown\}[\s\S]*icon=\{QueueIcon\}/)
  assert.match(header, /label=\{copy.queue\}/)
  assert.match(header, /pathname: '\/queue', params: \{ dark: '1' \}/)
  assert.doesNotMatch(controls, /QueueIcon|['"]\/queue['"]/)
  assert.match(controls, /<Toggle large \/>[\s\S]*chooseMode/)
})

test('T11 · Toast 只显示状态图标和单段可换行文本，触控穿透', () => {
  const overlay = read('src/ui/Overlay.tsx')
  const toastView = overlay.slice(overlay.indexOf('function ToastView('), overlay.indexOf('function SheetDialogView('))
  assert.match(toastView, /pointerEvents="none"/)
  assert.equal(toastView.match(/<Text\b/g)?.length, 1)
  assert.doesNotMatch(toastView, /Pressable|onPress|progress|numberOfLines|\b(?:minWidth|width|height):/)
  assert.doesNotMatch(overlay, /actionLabel|onAction|subtitle/)
})

test('P1 · 收藏页独立提供撤销，按原条目恢复收藏顺序', () => {
  const page = read('src/features/library/Favorites.tsx')
  assert.match(page, /label=\{w.undo\}/)
  assert.match(page, /favorite\(removed, true\)/)
})
