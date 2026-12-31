/**
 * 导航容器表面明暗与色彩映射（src/ui/navigationSurface.ts）
 *
 * 职责边界：
 * 1. 计算 Android 系统导航栏与状态栏图标的明暗判定（darkNavigationSurface / resolveQueuePaper）；
 * 2. 将应用当前浅色/深色色板映射为 Expo Router / React Navigation 的 Theme.colors（buildNavigationColors），
 *    确保 iOS 原生 RNSNavigationController.view（nativeContainerBackgroundColor）与 Tab 场景容器
 *    实时跟随全局深浅外观，避免 iOS 26+ 出栈圆角转场露出 DefaultTheme 浅灰白角块。
 */
type Paper = 'white' | 'warm' | 'night'

/** 伴读队列优先继承来源纸张；旧链接仅含 dark 参数时保留既有行为。 */
export function resolveQueuePaper(paper: unknown, dark: unknown, appDark: boolean): Paper {
  if (paper === 'white' || paper === 'warm' || paper === 'night') return paper
  return dark === '1' || (dark !== '0' && appDark) ? 'night' : 'white'
}

/**
 * 画报、预览和唱片页使用深色底，文章和队列使用各自纸色。
 * @param path 当前可见路由，不含来源栈分组。
 * @param appDark 应用当前是否处于夜间外观。
 * @param readerPaper 已解析跟随设置的阅读纸色。
 * @param params 仅识别队列的纸色和旧版明暗参数。
 * @returns 深底应使用浅色手势条或系统按键。
 */
export function darkNavigationSurface(
  path: string,
  appDark: boolean,
  readerPaper: Paper,
  params: { paper?: unknown; dark?: unknown },
): boolean {
  if (path === '/' || path === '/player' || path.startsWith('/photo/') || path.startsWith('/video/')) return true
  if (path === '/queue') return resolveQueuePaper(params.paper, params.dark, appDark) === 'night'
  if (/^\/(?:story|(?:news|library)\/article)\/[^/]+$/.test(path)) return readerPaper === 'night'
  return appDark
}

/**
 * 根据应用色板生成同步给 Expo Router / React Navigation ThemeProvider 的色彩表。
 * NativeStackView 会读取 Theme.colors.background 并下发为 iOS 原生容器底色
 * （RNSNavigationController.view.backgroundColor），因此 background 必须严格绑定 colors.paper。
 */
export function buildNavigationColors(colors: {
  paper: string
  white: string
  ink: string
  line: string
  green: string
  red: string
}) {
  return {
    primary: colors.green,
    background: colors.paper,
    card: colors.white,
    text: colors.ink,
    border: colors.line,
    notification: colors.red,
  }
}
