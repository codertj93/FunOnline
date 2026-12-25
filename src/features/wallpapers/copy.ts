/** 壁纸库标题、筛选维度与相册无障碍文案。 */
const nature = '自然'
const coast = '海岸'

export const galleryCopy = {
  title: '壁纸库',
  nature, coast,
  sections: ['全部', nature, '城市', '静物'],
  categories: [nature, '沙漠', coast, '抽象', '音乐', '耳机', '城市', '植物', '建筑', '海洋', '静物'],
  latest: '最新',
  featured: '精选',
  recentFirst: '按时间排序',
  editorFirst: '按精选顺序排列',
  restricted: '仅预览',
  thumbnail: (title: string, page: number, total: number) => `查看${title}，第${page}张，共${total}张`,
}
