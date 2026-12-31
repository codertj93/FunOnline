/**
 * UI 可达性、对比度、表单校验与存储/隐私诚实披露回归测试（tests/ui-regression.test.mjs）
 *
 * 覆盖审批清单：
 * - PV04：深浅主题破坏性实心按钮（dangerFill / onDanger）sRGB 相对亮度对比度 ≥ 4.5:1；
 * - PV01：白纸 / 暖纸 / 夜读三套队列纸面文字与心形前景对比度 ≥ 4.5:1；
 * - PV10：意见反馈 validateFeedback 覆蓋 0/1/9/10/500/501 字与空/合法/非法邮箱分字段提示；
 * - PV02 / E09 / E17 / PV05 / PV07 / PV08 / PV09 / PV12 / PV13 / E03 / E07：
 *   校验矮屏折叠阈值、缓存去 0 B 口径、隐私页全源披露与中文徽章、队列虚拟化与单关闭锁、预览可取消下载等契约。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { validateFeedback } from '../src/data/rules.ts'
import { w } from '../src/ui/words.ts'

const prefStore = new Map()
const mocks = {
  'react-native': {
    Platform: { OS: 'android', select: (obj) => obj.android ?? obj.default },
    StyleSheet: { create: (x) => x, hairlineWidth: 0.5 },
    useColorScheme: () => 'light',
  },
  '@/data/library': {
    value: (key) => prefStore.get(key),
    persist: (key, val) => {
      prefStore.set(key, val)
      return true
    },
  },
  zustand: {
    create: (init) => {
      let state = init()
      const useStore = (selector) => (selector ? selector(state) : state)
      useStore.getState = () => state
      useStore.setState = (next) => {
        state = { ...state, ...(typeof next === 'function' ? next(state) : next) }
      }
      return useStore
    },
  },
}

globalThis.uiRegressionMocks = mocks
registerHooks({
  resolve(name, context, next) {
    if (name === '@/platform/diagnostics') {
      return {
        shortCircuit: true,
        url: new URL('../src/platform/diagnostics.ts', import.meta.url).href,
      }
    }
    if (name === '@/data/storage') {
      return {
        shortCircuit: true,
        url: new URL('../src/data/storage.ts', import.meta.url).href,
      }
    }
    if (name === './library' && context.parentURL?.endsWith('/storage.ts')) {
      name = '@/data/library'
    }
    if (Object.hasOwn(mocks, name)) {
      const mod = mocks[name]
      const exports = Object.keys(mod)
        .filter((k) => k !== 'default')
        .map(
          (k) =>
            `export const ${k} = globalThis.uiRegressionMocks[${JSON.stringify(name)}][${JSON.stringify(k)}];`,
        )
        .join('\n')
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(exports),
      }
    }
    return next(name, context)
  },
})

const { lightPalette, darkPalette } = await import('../src/ui/theme.ts')

const read = (relPath) =>
  readFileSync(new URL('../' + relPath, import.meta.url), 'utf8')

/** 将 #RRGGBB 十六进制颜色换算为 WCAG 2.x sRGB 相对亮度。 */
function relativeLuminance(hex) {
  const clean = hex.replace('#', '')
  assert.equal(clean.length, 6, `无效十六进制颜色: ${hex}`)
  const channels = [0, 2, 4].map((offset) => {
    const c = Number.parseInt(clean.slice(offset, offset + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

/** 计算两种不透明色之间的 WCAG 对比度。 */
function contrastRatio(hexA, hexB) {
  const a = relativeLuminance(hexA)
  const b = relativeLuminance(hexB)
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)
  return (lighter + 0.05) / (darker + 0.05)
}

/** 从源码块提取指定色板键的值（例如 white / warm / night）。 */
function extractHexBlock(source, blockName, keys) {
  const blockMatch = source.match(
    new RegExp(`${blockName}\\s*:\\s*\\{([\\s\\S]*?)\\}`, 'm'),
  )
  assert.ok(blockMatch, `未找到色板定义块: ${blockName}`)
  const block = blockMatch[1]
  const result = {}
  for (const key of keys) {
    const m = block.match(new RegExp(`${key}\\s*:\\s*'(#(?:[0-9a-fA-F]{6}))'`))
    assert.ok(m, `未找到 ${blockName}.${key} 颜色值`)
    result[key] = m[1]
  }
  return result
}

test('PV04 · 深浅主题实心破坏性按钮（dangerFill / onDanger）对比度均 ≥ 4.5:1', () => {
  const lightRatio = contrastRatio(lightPalette.dangerFill, lightPalette.onDanger)
  const darkRatio = contrastRatio(darkPalette.dangerFill, darkPalette.onDanger)
  assert.ok(
    lightRatio >= 4.5,
    `浅色破坏性实心按钮对比度不足: ${lightRatio.toFixed(2)}:1`,
  )
  assert.ok(
    darkRatio >= 4.5,
    `深色破坏性实心按钮对比度不足: ${darkRatio.toFixed(2)}:1`,
  )
})

test('PV01 · 白纸 / 暖纸 / 夜读三套队列纸面文字与心形前景对比度均 ≥ 4.5:1', () => {
  const queueSrc = read('src/features/music/Queue.tsx')
  const sharedSrc = read('src/features/library/shared.tsx')

  const queueBlock = queueSrc.slice(
    queueSrc.indexOf('const QUEUE_PALETTES'),
    queueSrc.indexOf('const duration'),
  )
  const likeBlock = sharedSrc.slice(
    sharedSrc.indexOf('const PAPER_LIKE_COLORS'),
    sharedSrc.indexOf('export type LikePaperTheme'),
  )

  for (const paper of ['white', 'warm', 'night']) {
    const q = extractHexBlock(queueBlock, paper, [
      'surface',
      'text',
      'muted',
      'active',
      'soft',
    ])
    const like = extractHexBlock(likeBlock, paper, ['idle', 'active'])

    for (const bgKey of ['surface', 'soft']) {
      for (const fgKey of ['text', 'muted', 'active']) {
        const ratio = contrastRatio(q[fgKey], q[bgKey])
        assert.ok(
          ratio >= 4.5,
          `Queue.${paper} ${fgKey}(${q[fgKey]}) on ${bgKey}(${q[bgKey]}) 对比度 ${ratio.toFixed(2)}:1 < 4.5:1`,
        )
      }
      for (const heartKey of ['idle', 'active']) {
        const ratio = contrastRatio(like[heartKey], q[bgKey])
        assert.ok(
          ratio >= 4.5,
          `Like.${paper} ${heartKey}(${like[heartKey]}) on Queue.${paper}.${bgKey}(${q[bgKey]}) 对比度 ${ratio.toFixed(2)}:1 < 4.5:1`,
        )
      }
    }
  }
})

test('PV10 · validateFeedback 覆盖 0/1/9/10/500/501 字与空/合法/非法邮箱分字段校验', () => {
  assert.deepEqual(validateFeedback('', ''), {
    ok: false,
    length: 0,
    remaining: 10,
    overBy: 0,
    bodyError: 'tooShort',
    emailError: false,
  })
  assert.deepEqual(validateFeedback('好', ''), {
    ok: false,
    length: 1,
    remaining: 9,
    overBy: 0,
    bodyError: 'tooShort',
    emailError: false,
  })
  assert.deepEqual(validateFeedback('字'.repeat(9), ''), {
    ok: false,
    length: 9,
    remaining: 1,
    overBy: 0,
    bodyError: 'tooShort',
    emailError: false,
  })
  assert.deepEqual(validateFeedback('字'.repeat(10), ''), {
    ok: true,
    length: 10,
    remaining: 0,
    overBy: 0,
    bodyError: null,
    emailError: false,
  })
  assert.deepEqual(validateFeedback('字'.repeat(500), 'demo@example.com'), {
    ok: true,
    length: 500,
    remaining: 0,
    overBy: 0,
    bodyError: null,
    emailError: false,
  })
  assert.deepEqual(validateFeedback('字'.repeat(501), ''), {
    ok: false,
    length: 501,
    remaining: 0,
    overBy: 1,
    bodyError: 'tooLong',
    emailError: false,
  })
  assert.deepEqual(validateFeedback('字'.repeat(10), 'not-an-email'), {
    ok: false,
    length: 10,
    remaining: 0,
    overBy: 0,
    bodyError: null,
    emailError: true,
  })
  assert.deepEqual(validateFeedback('短', 'a@b'), {
    ok: false,
    length: 1,
    remaining: 9,
    overBy: 0,
    bodyError: 'tooShort',
    emailError: true,
  })

  const feedbackSrc = read('src/features/feedback/index.tsx')
  assert.match(feedbackSrc, /validateFeedback\(/)
  assert.match(feedbackSrc, /w\.feedbackRemaining/)
  assert.match(feedbackSrc, /w\.feedbackTooLong/)
  assert.match(feedbackSrc, /w\.feedbackEmailInvalid/)
  assert.doesNotMatch(feedbackSrc, /w\.invalid/)
})

test('PV02 · 我的页矮屏/横屏/大字号自动折叠头部且空收藏兜底使用本地内置静态图', () => {
  const librarySrc = read('src/features/library/index.tsx')
  const carouselSrc = read('src/features/library/FavoriteCarousel.tsx')

  assert.match(librarySrc, /COMPACT_HEIGHT_LIMIT\s*=\s*560/)
  assert.match(librarySrc, /COMPACT_FONT_SCALE\s*=\s*1\.5/)
  assert.match(librarySrc, /compact=\{compactHeader\}/)
  assert.match(librarySrc, /art\[fallbackPhoto/)
  assert.match(carouselSrc, /if\s*\(compact\)/)
  assert.match(carouselSrc, /minHeight:\s*56/)
})

test('E09 / E17 / PV06 / PV10 · 存储页去 0 B 误导宣称，隐私页全源披露且中文徽章无 OFF', () => {
  const storageSrc = read('src/features/library/Storage.tsx')

  assert.doesNotMatch(storageSrc, /getCachePathAsync/)
  assert.doesNotMatch(storageSrc, /' B'/)
  assert.doesNotMatch(storageSrc, /text="OFF"/)
  assert.match(storageSrc, /w\.cacheScopeManaged/)
  assert.match(storageSrc, /w\.cacheScopeCleaned/)
  assert.match(storageSrc, /w\.telemetryOff/)

  assert.equal(w.telemetryOff, '已关闭')
  assert.doesNotMatch(w.telemetryOff, /\bOFF\b/i)
  for (const requiredSource of [
    'Bing',
    'Picsum',
    '理想生活实验室',
    '爱范儿',
    '少数派',
    '一言',
    'Audius',
  ]) {
    assert.ok(
      w.privacyText.includes(requiredSource),
      `隐私说明缺少实际开放数据源披露: ${requiredSource}`,
    )
  }
})

test('E03 / E05 / PV05 / PV07 / PV08 / PV09 / PV12 / PV13 / E07 / E10 · 关键 UI 回归防线', () => {
  const settingsSrc = read('src/features/library/Settings.tsx')
  assert.match(settingsSrc, /w\.themeSaveFail/)
  assert.match(settingsSrc, /w\.livePrefSaveFail/)
  assert.match(settingsSrc, /w\.liveStaleBadge/)
  assert.match(settingsSrc, /w\.themeModeLabel/)

  const miniSrc = read('src/features/music/MiniPlayer.tsx')
  assert.match(miniSrc, /rgba\(22, 28, 38, 0\.95\)/)
  assert.match(miniSrc, /rgba\(252, 250, 245, 0\.96\)/)
  assert.match(miniSrc, /width:\s*48[\s\S]*height:\s*48/)

  const controlsSrc = read('src/features/music/controls.tsx')
  assert.match(controlsSrc, /hitSize\s*=\s*large\s*\?\s*74\s*:\s*48/)

  const musicSrc = read('src/features/music/index.tsx')
  assert.match(musicSrc, /\{featured\.title\}/)
  assert.match(musicSrc, /w\.moreActions/)
  assert.doesNotMatch(musicSrc, /VOL\./)

  const queueSrc = read('src/features/music/Queue.tsx')
  assert.match(queueSrc, /<FlatList/)
  assert.match(queueSrc, /closingRef/)
  assert.match(queueSrc, /translateY/)
  assert.match(queueSrc, /paperTheme=\{paperTheme\}/)

  const previewSrc = read('src/features/wallpapers/Preview.tsx')
  assert.match(previewSrc, /photoOriginList\(token\)/)
  assert.match(previewSrc, /new AbortController\(\)/)
  assert.match(previewSrc, /w\.saveCancelAction/)
  assert.match(previewSrc, /list\.length > 1 \?/)
  assert.doesNotMatch(previewSrc, /icon=\{Close\}[^\n]*disabled=\{busy\}/)
})

test('T11 · 深浅主题色板映射到导航容器底色时与纸面色完全一致', async () => {
  const { buildNavigationColors } = await import('../src/ui/navigationSurface.ts')
  assert.equal(buildNavigationColors(darkPalette).background, darkPalette.paper)
  assert.equal(buildNavigationColors(lightPalette).background, lightPalette.paper)
  assert.ok(relativeLuminance(buildNavigationColors(darkPalette).background) < 0.02)
})

test('UC01 · 深浅主题 BottomSheet 选项与顶部灵动 Toast 语义令牌均满足 WCAG AA ≥ 4.5:1', () => {
  for (const [name, palette] of [
    ['light', lightPalette],
    ['dark', darkPalette],
  ]) {
    const pairs = [
      ['ink on sheet', palette.ink, palette.sheet],
      ['ink on sheetOptionBg', palette.ink, palette.sheetOptionBg],
      ['green on sheetOptionSelectedBg', palette.green, palette.sheetOptionSelectedBg],
      ['toastInk on toastSurface', palette.toastInk, palette.toastSurface],
      ['toastAccent on toastSurface', palette.toastAccent, palette.toastSurface],
      ['toastErrorInk on toastErrorBg', palette.toastErrorInk, palette.toastErrorBg],
    ]
    for (const [label, fg, bg] of pairs) {
      const ratio = contrastRatio(fg, bg)
      assert.ok(
        ratio >= 4.5,
        `${name} ${label} (${fg} on ${bg}) 对比度 ${ratio.toFixed(2)}:1 < 4.5:1`,
      )
    }
  }
})

test('UC02 · 全站弹层统一、视频竖屏 Sheet 主题化、顶部 Toast 与高频交互回归防线', () => {
  const sheetSrc = read('src/ui/BottomSheet.tsx')
  assert.match(sheetSrc, /Gesture\.Pan\(\)/)
  assert.match(sheetSrc, /closingRef/)
  assert.match(sheetSrc, /closingSV/)
  assert.match(sheetSrc, /accessibilityViewIsModal/)
  assert.match(sheetSrc, /BackHandler/)

  const overlaySrc = read('src/ui/Overlay.tsx')
  assert.match(overlaySrc, /<BottomSheet/)
  assert.match(overlaySrc, /justifyContent:\s*'flex-start'/)
  assert.match(overlaySrc, /colors\.toastSurface|colors\.toastInk/)
  assert.doesNotMatch(overlaySrc, /#161C26/)

  const videoSrc = read('src/features/video/VideoPlayerScreen.tsx')
  assert.match(videoSrc, /<BottomSheet/)
  assert.match(videoSrc, /<SideDrawer/)
  assert.match(videoSrc, /colors\.sheetOptionSelectedBg/)
  assert.match(videoSrc, /seekRippleWrap/)
  assert.doesNotMatch(videoSrc, /#131822/)

  const tabBarSrc = read('src/app/(tabs)/_layout.tsx')
  assert.match(tabBarSrc, /emitTabReselect\(/)
  assert.match(tabBarSrc, /TabSlotButton/)
  assert.doesNotMatch(tabBarSrc, /opacity:\s*pressed\s*\?\s*0\.68/)

  const miniSrc = read('src/features/music/MiniPlayer.tsx')
  assert.match(miniSrc, /Gesture\.Pan\(\)/)
  assert.match(miniSrc, /skipTrack/)

  const cinemaSrc = read('src/features/video/Cinema.tsx')
  assert.match(cinemaSrc, /<CinemaSkeleton/)
  assert.match(cinemaSrc, /removeVideoResume/)
  assert.match(cinemaSrc, /searchHotKeywords/)

  const settingsSrc = read('src/features/library/Settings.tsx')
  assert.match(settingsSrc, /<Segments/)

  const musicHeroSrc = read('src/features/music/index.tsx')
  assert.match(musicHeroSrc, /computeFeaturedTitleMetrics/)
  assert.match(musicHeroSrc, /minWidth:\s*0/)
  assert.match(musicHeroSrc, /numberOfLines=\{2\}/)
  assert.match(musicHeroSrc, /flexShrink:\s*0/)
})
