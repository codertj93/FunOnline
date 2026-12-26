/** 画报封面、收藏册与个人设置的显示及读屏文案。 */
export const editionCopy = {
  gallery: '壁纸库',
  previous: '上一期',
  next: '下一期',
  issue: '本期配乐',
  covers: ['雨夜电车', '落日标本', '一片叶子', '唱片侧面'],
  settings: '设置',
  collection: '我的收藏',
  groups: ['全部', '壁纸', '文章', '音乐'],
  history: ['最近浏览', '最近收听'],
  browse: '去看画报',
  listen: '去听音乐',
  empty: ['还没有浏览记录', '还没有播放记录'],
  management: '本机与支持',
  clear: '清空最近记录',
  confirm: '清空最近浏览和收听记录？已收藏的内容会保留。',
  cleared: '已清空最近记录',
  recentHint: ['打开壁纸预览或文章后，会显示在这里。', '实际播放过的曲目会显示在这里。'],
  local: '浏览和收听记录各保留最近 30 条，仅存本机。清空不会影响收藏和当前播放。',
  large: '放大文章正文',
  prefs: '阅读与记录',
  vol: (i: number, n: number) =>
    'VOL. ' +
    String(i + 1).padStart(2, '0') +
    '   /   ' +
    String(n).padStart(2, '0'),
  count: (n: number) => 'MY COLLECTION   /   ' + String(n).padStart(2, '0'),
}
