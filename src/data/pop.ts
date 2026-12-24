/** M1 · 本地流行歌单与外部平台入口分开建模，避免把平台 ID 写入播放快照。 */

/** 完整音频及许可记录见 docs/qa/14-流行音乐与来源.md，顺序与默认播放队列一致。 */
export const popCatalog = [
  { id: 'retro-synths', title: 'Retro Synths', seconds: 223, pic: 12 },
  { id: 'funky-pop', title: 'Funky Pop', seconds: 143, pic: 3 },
  { id: 'city-in-the-rearview', title: 'City In The Rearview', seconds: 176, pic: 7 },
  { id: 'bouncing', title: 'Bouncing', seconds: 88, pic: 4 },
  { id: 'venus-2', title: 'Venus', seconds: 301, pic: 9 },
  { id: 'happy-dance-2', title: 'Happy Dance', seconds: 156, pic: 6 },
  { id: 'saturn-1', title: 'Saturn', seconds: 180, pic: 5 },
  { id: 'morning-light', title: 'Morning Light', seconds: 313, pic: 0 },
] as const

/** 仅允许打开已核对的 Apple Music 中国区单曲页，不拼接用户输入或第三方播放地址。 */
export const weekndSongs = [
  { title: 'Blinding Lights', id: '1488408568' },
  { title: 'Die For You', id: '1440872304' },
  { title: 'The Hills', id: '1440826383' },
  { title: 'Dancing In The Flames', id: '1768635695' },
] as const

/** 返回白名单内的官方单曲页面，未知标识不允许外跳。 */
export function appleSongPage(id: string): string | null {
  return weekndSongs.some(song => song.id === id) ? `https://music.apple.com/cn/song/${id}` : null
}
