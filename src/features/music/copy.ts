/** 乐库与伴听播放抽屉的界面及读屏文案。 */
export const musicCopy = {
  tabs: ['推荐', '全部曲目', '最近播放'],
  collection: '画报原声',
  issue: '本期配乐',
  playlists: '曲风歌单',
  all: (n: number) => '全部 ' + n + ' 首',
  count: (n: number) => n + ' 首',
  historyEmpty: '还没有播放记录',
  queue: '播放队列',
  upcoming: '接下来播放',
  prioritize: '下一首播放',
  hint: '点右侧箭头优先播放',
  more: '展开播放队列',
  less: '收至半屏',
  close: '关闭播放队列',
}
