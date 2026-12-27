/** Android 系统导航栏只根据最上层可见页面选择图标色，手势区域由页面本身绘制。 */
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
  if (path === '/' || path === '/player' || path.startsWith('/photo/')) return true
  if (path === '/queue') return resolveQueuePaper(params.paper, params.dark, appDark) === 'night'
  if (/^\/(?:story|(?:news|library)\/article)\/[^/]+$/.test(path)) return readerPaper === 'night'
  return appDark
}
