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

test('T11 · Android 手势条按页面实际底色切换，深色应用内的暖纸队列仍需深色图标', async () => {
  const { darkNavigationSurface } = await import('../src/ui/navigationSurface.ts')
  for (const appDark of [false, true]) {
    for (const path of ['/', '/photo/tram', '/player']) {
      assert.equal(darkNavigationSurface(path, appDark, 'white', {}), true)
    }
    for (const path of ['/library', '/news', '/music', '/library/settings']) {
      assert.equal(darkNavigationSurface(path, appDark, 'night', {}), appDark)
    }
    for (const paper of ['white', 'warm', 'night']) {
      for (const path of ['/story/tram', '/library/article/tram', '/news/article/tram', '/queue']) {
        assert.equal(darkNavigationSurface(path, appDark, paper, { paper }), paper === 'night')
      }
    }
    assert.equal(darkNavigationSurface('/queue', appDark, 'night', { dark: '0' }), false)
    assert.equal(darkNavigationSurface('/queue', appDark, 'white', { dark: '1' }), true)
    assert.equal(darkNavigationSurface('/queue', appDark, 'white', { paper: ['night'] }), appDark)
  }
})

test('T11 · 启动帷幕由 JS 定时器兜底结束，Android 浮层复用主窗口而非原生 Dialog', () => {
  const launch = read('src/ui/LaunchScreen.tsx')
  assert.match(launch, /finishTimer = setTimeout\(onFinished/)
  assert.doesNotMatch(launch, /scheduleOnRN\(onFinished\)/)
  const root = read('src/app/_layout.tsx')
  assert.match(root, /const statusStyle = darkSurface \? 'light' : 'dark'/)
  const tools = read('src/features/news/ReaderTools.tsx')
  assert.match(tools, /PanelOverlay/)
  assert.doesNotMatch(tools, /<Modal\b/)
  const article = read('src/features/news/Article.tsx')
  assert.doesNotMatch(article, /<Modal\b/)
  assert.doesNotMatch(article, /\bModal,/)
  const overlay = read('src/ui/PanelOverlay.tsx')
  assert.match(overlay, /BackHandler\.addEventListener/)
  assert.match(overlay, /Platform\.OS === 'android'/)
})

test('T11 · /player 空队列深链回落夜间队列，与导航栏与状态栏明暗一致', async () => {
  const { darkNavigationSurface, resolveQueuePaper } = await import('../src/ui/navigationSurface.ts')
  const player = read('src/features/music/PlayerScreen.tsx')
  assert.match(player, /if \(!t\) \{\s*return \(\s*<View style=\{\{ flex: 1, backgroundColor: '#121315' \}\}>\s*<Queue paperOverride="night" \/>/)
  const queue = read('src/features/music/Queue.tsx')
  assert.match(queue, /paperOverride\?: 'white' \| 'warm' \| 'night'/)
  assert.match(queue, /resolveQueuePaper\(paperOverride \?\? paper, dark, isDark\)/)
  for (const appDark of [false, true]) {
    const surface = darkNavigationSurface('/player', appDark, 'white', {})
    assert.equal(surface, true)
    assert.equal(resolveQueuePaper('night', appDark ? 'light' : 'dark', appDark), 'night')
  }
  assert.match(queue, /Math\.min\(height - insets\.top - 8, Math\.max\(240, height \* 0\.86\)\)/)
})

test('T11 · PanelOverlay 经根节点 Portal 绘制并隐藏底层导航树焦点，无 Android 原生 Dialog', () => {
  const overlay = read('src/ui/PanelOverlay.tsx')
  assert.match(overlay, /export function PanelOverlayHost/)
  assert.match(overlay, /useSyncExternalStore/)
  assert.match(overlay, /importantForAccessibility="no-hide-descendants"|importantForAccessibility="yes"/)
  assert.match(overlay, /accessibilityViewIsModal/)
  assert.match(overlay, /PanelOverlayHost/)
  const root = read('src/app/_layout.tsx')
  assert.match(root, /import \{ PanelOverlayHost, usePanelOverlayOpen \} from '@\/ui\/PanelOverlay'/)
  assert.match(root, /collapsable=\{false\}/)
  assert.match(root, /Platform\.OS === 'android' && panelOpen \? 'no-hide-descendants' : 'auto'/)
  assert.match(root, /<PanelOverlayHost \/>/)
  const note = read('src/features/news/NoteEditor.tsx')
  assert.match(note, /\} finally \{/)
})

test('T11 · Android 原生导航栏在 API 30+ 直接写 WindowInsetsController，覆盖全版本守卫', () => {
  const native = read('modules/fun-window/android/src/main/java/app/funonline/window/FunWindowModule.kt')
  assert.match(native, /setSystemBarsAppearance/)
  assert.match(native, /window\.insetsController/)
  assert.match(native, /WindowCompat\.setDecorFitsSystemWindows\(window, false\)/)
  assert.match(native, /isNavigationBarContrastEnforced = false/)
  assert.match(native, /VANILLA_ICE_CREAM/)
  assert.match(native, /Build\.VERSION_CODES\.O && !darkSurface/)
  assert.match(native, /onConfigurationChanged/)
  assert.match(native, /onWindowFocusChanged/)
})

test('T11 · 导航容器 ThemeProvider 与原生根窗口底色跟随深浅主题，杜绝 iOS 出栈白角块', async () => {
  const { buildNavigationColors } = await import('../src/ui/navigationSurface.ts')

  const darkNav = buildNavigationColors({
    paper: '#121417',
    white: '#1B1F25',
    ink: '#F3EFE8',
    line: '#2B3038',
    green: '#FF9965',
    red: '#E56B5B',
  })
  assert.equal(darkNav.background, '#121417')
  assert.equal(darkNav.card, '#1B1F25')
  assert.equal(darkNav.text, '#F3EFE8')
  assert.notEqual(darkNav.background, 'rgb(242, 242, 242)')

  const lightNav = buildNavigationColors({
    paper: '#FCFAF5',
    white: '#FFFFFF',
    ink: '#201F1B',
    line: '#E7E2DA',
    green: '#AC3917',
    red: '#B22F24',
  })
  assert.equal(lightNav.background, '#FCFAF5')
  assert.equal(lightNav.card, '#FFFFFF')

  const root = read('src/app/_layout.tsx')
  assert.match(root, /ThemeProvider/)
  assert.match(root, /<ThemeProvider value=\{navigationTheme\}>/)
  assert.match(root, /buildNavigationColors\(colors\)/)
  assert.match(root, /SystemUI\.setBackgroundColorAsync\(colors\.paper\)/)
  assert.match(root, /<GestureHandlerRootView style=\{\{ flex: 1, backgroundColor: colors\.paper \}\}>/)

  const tabs = read('src/app/(tabs)/_layout.tsx')
  assert.match(tabs, /sceneStyle:\s*\{\s*backgroundColor:\s*colors\.paper\s*\}/)
})
