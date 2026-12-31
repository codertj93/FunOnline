/**
 * 第一期本地样板内容目录（壁纸 / 资讯 / 试听曲目与歌单）
 *
 * 说明：图片、原有试听 WAV 与 CC0 流行音乐 均随内测包内置，供离线及本地 Mock 闭环体验，
 * 不含任何未授权线上源或生产密钥。
 */
import { popCatalog } from './pop'
import { buildOfflineSampleVideos, registerOfflineSampleVideos } from './videoSources'
import { useQuery } from '@tanstack/react-query'
export const art: number[] = [
  require('../../assets/mock/images/0.jpg'),
  require('../../assets/mock/images/1.jpg'),
  require('../../assets/mock/images/2.jpg'),
  require('../../assets/mock/images/3.jpg'),
  require('../../assets/mock/images/4.jpg'),
  require('../../assets/mock/images/5.jpg'),
  require('../../assets/mock/images/6.jpg'),
  require('../../assets/mock/images/7.jpg'),
  require('../../assets/mock/images/8.jpg'),
  require('../../assets/mock/images/9.jpg'),
  require('../../assets/mock/images/10.jpg'),
  require('../../assets/mock/images/11.jpg'),
  require('../../assets/mock/images/12.jpg'),
  require('../../assets/mock/images/13.jpg'),
  require('../../assets/mock/images/14.jpg'),
]
export const photos = [
  {
    id: 'lake',
    title: '山间有风',
    tags: ['自然', '山间', '湖泊', '帆船'],
    date: '2026-12-18',
    pic: 0,
    save: true,
  },
  {
    id: 'dune',
    title: '沙丘的背面',
    tags: ['自然', '沙漠', '日落'],
    date: '2026-12-20',
    pic: 1,
    save: true,
  },
  {
    id: 'foam',
    title: '潮汐线',
    tags: ['自然', '海岸', '海浪'],
    date: '2026-12-22',
    pic: 2,
    save: true,
  },
  {
    id: 'glass',
    title: '落日标本',
    tags: ['静物', '抽象', '光影'],
    date: '2026-12-21',
    pic: 3,
    save: true,
  },
  {
    id: 'record',
    title: '唱片侧面',
    tags: ['静物', '音乐', '黑胶'],
    date: '2026-12-17',
    pic: 4,
    save: true,
  },
  {
    id: 'silver',
    title: '银色回声',
    tags: ['静物', '音乐', '耳机'],
    date: '2026-12-19',
    pic: 5,
    save: false,
  },
{"id": "magnolia", "title": "一枝白玉兰", "tags": ["自然", "植物", "春天", "花卉"], "date": "2026-12-16", "pic": 6, "save": true}, {"id": "tram", "title": "雨天末班车", "tags": ["城市", "街道", "电车", "雨天"], "date": "2026-12-15", "pic": 7, "save": true}, {"id": "salt", "title": "盐湖的褶皱", "tags": ["自然", "抽象", "盐湖", "粉色"], "date": "2026-12-14", "pic": 8, "save": true}, {"id": "beacon", "title": "守望北岸", "tags": ["海岸", "灯塔", "海边"], "date": "2026-12-13", "pic": 9, "save": true}, {"id": "arch", "title": "穿过朱红色的拱门", "tags": ["建筑", "城市", "抽象"], "date": "2026-12-12", "pic": 10, "save": true}, {"id": "pine", "title": "松间落雪", "tags": ["自然", "雪山", "植物", "冬天"], "date": "2026-12-11", "pic": 11, "save": true}, {"id": "jelly", "title": "海里的灯", "tags": ["海洋", "水母", "自然"], "date": "2026-12-10", "pic": 12, "save": false}, {"id": "fern", "title": "雨停在叶尖", "tags": ["植物", "自然", "水滴"], "date": "2026-12-09", "pic": 13, "save": true}, {"id": "vase", "title": "光落在陶罐上", "tags": ["静物", "建筑", "光影"], "date": "2026-12-08", "pic": 14, "save": true}]
export const articles = [
  {
    id: 'sound',
    title: '摘下耳机后，音乐该停在哪一秒？',
    channel: '科技',
    date: '2026-12-22',
    pic: 5,
    url: 'https://docs.expo.dev/versions/latest/sdk/audio/',
    body: '试想地铁进站，你摘下耳机，想听清站名。此刻最重要的功能，可能是音乐及时停下。\n\n播放器需要区分耳机断开、通话打断和手动暂停。前两种都来自系统，只有最后一种清楚表达了人的意愿。重新连上耳机时，把继续播放的决定留给听众。',
  },
  {
    id: 'light',
    title: '让透明的物体显出轮廓',
    channel: '设计',
    date: '2026-12-21',
    pic: 3,
    url: null,
    body: '玻璃球的边缘映着周围的颜色。试着在窗旁铺一张深色纸，再把白纸慢慢移近球体。\n\n留意最先亮起来的那一小段弧线。它的位置能告诉你，光源离玻璃还有多远。',
  },
  {
    id: 'groove',
    title: '黑胶唱片的下一次回潮',
    channel: '设计',
    date: '2026-12-20',
    pic: 4,
    url: null,
    body: '轻放唱针，翻面，读封套。唱片把听一张专辑的时间分成两半，也给了听众一次停下来想想的机会。',
  },
  {
    id: 'offline',
    title: '没有网络时，收藏去了哪里？',
    channel: '应用',
    date: '2026-12-18',
    pic: 0,
    url: 'https://docs.expo.dev/versions/latest/sdk/sqlite/',
    body: '收藏夹里可以只留下一条索引。它体积小、读取快，适合在本机保存。\n\n索引能帮你找回作品，却不等于保存了原图。需要在无网络的地方使用壁纸时，可以提前将它保存到相册。',
  },
{"id": "tram", "title": "雨夜拍摄，等一辆车经过", "channel": "设计", "date": "2026-12-17", "pic": 7, "url": null, "body": "傍晚雨停，街灯和车窗在路面上投下两道窄窄的亮光。把相机放低，等一辆车驶到光带交汇的地方。\n\n路人撑起的伞恰好能挡住刺眼的店招。多等一个红灯，画面里的人和车又会换一种排列。"}, {"id": "leaf", "title": "一片叶子的两种绿色", "channel": "设计", "date": "2026-12-16", "pic": 13, "url": null, "body": "同一片叶子，顺光时看得清表面的水滴，逆光时叶脉像一小张地图。\n\n把白纸放在背光一面，稍稍转动，比较阴影里哪几条叶脉先显现出来。"}, {"id": "queue", "title": "随机播放为什么总遇到同一首？", "channel": "科技", "date": "2026-12-15", "pic": 12, "url": null, "body": "每次都从整张歌单里抽一首，刚刚听过的歌也可能再次出现。\n\n随身画报的试玩队列会把听过的歌放在一边。一轮结束再打乱，按上一首时沿着刚刚走过的顺序返回。"}, {"id": "save", "title": "保存图片前，为什么只需要添加权限？", "channel": "应用", "date": "2026-12-14", "pic": 6, "url": null, "body": "选择一张壁纸保存到手机，只需要向相册添加一张新照片。\n\n即使暂时拒绝添加，仍然可以用心形按钮记下作品，之后再决定是否保存。"}, {"id": "arch", "title": "用一条阴影分开冷暖", "channel": "设计", "date": "2026-12-13", "pic": 10, "url": null, "body": "朱红墙面围出一块蓝天。一道阴影让正午的建筑多了一层深度。\n\n沿着墙向前走几步，把画面边缘与拱门的一侧对齐，比较留白位置的变化。"}, {"id": "sizing", "title": "图片如何适应不同尺寸的屏幕？", "channel": "科技", "date": "2026-12-12", "pic": 11, "url": null, "body": "同一张正方形照片，铺满竖屏时会裁掉左右两边。选择完整显示就能看到原来的构图。\n\n在壁纸预览中轻点底部标题切换适配方式，留意松枝和远山在画面里的位置。"}, {"id": "album", "title": "重新找回上一次的播放位置", "channel": "应用", "date": "2026-12-11", "pic": 9, "url": null, "body": "播放中关闭应用，再打开时可以看到上一次的歌名。\n\n播放器会保留进度并等待你点按播放。重新接上耳机时，也请先确认输出设备。"}, {"id": "expo-image", "title": "图像加载与缓存的实现说明", "channel": "科技", "date": "2026-12-10", "pic": 8, "url": "https://docs.expo.dev/versions/latest/sdk/image/", "body": ""}]
const samples = [
  {
    id: 'night',
    title: '城市夜航',
    pic: 4,
    seconds: 36,
    file: require('../../assets/mock/audio/samples/0.m4a'),
  },
  {
    id: 'sun',
    title: '落日频率',
    pic: 3,
    seconds: 36,
    file: require('../../assets/mock/audio/samples/1.m4a'),
  },
  {
    id: 'tide',
    title: '潮汐时刻',
    pic: 2,
    seconds: 36,
    file: require('../../assets/mock/audio/samples/2.m4a'),
  },
  {
    id: 'mist',
    title: '雾中漫步',
    pic: 0,
    seconds: 36,
    file: require('../../assets/mock/audio/samples/3.m4a'),
  },
]
// Metro 需要静态资源路径。由曲目 ID 约束映射，漏打包任何一首都应在类型检查时失败。
const popFiles: Record<typeof popCatalog[number]['id'], number> = {
  'retro-synths': require('../../assets/mock/audio/retro-synths.m4a'),
  'funky-pop': require('../../assets/mock/audio/funky-pop.m4a'),
  'city-in-the-rearview': require('../../assets/mock/audio/city-in-the-rearview.m4a'),
  'bouncing': require('../../assets/mock/audio/bouncing.m4a'),
  'venus-2': require('../../assets/mock/audio/venus-2.m4a'),
  'happy-dance-2': require('../../assets/mock/audio/happy-dance-2.m4a'),
  'saturn-1': require('../../assets/mock/audio/saturn-1.m4a'),
  'morning-light': require('../../assets/mock/audio/morning-light.m4a'),
}

/** 流行分区和内置播放器共用同一批音频资源及署名。 */
export const popTracks = popCatalog.map(track => ({
  ...track,
  artist: 'HoliznaCC0',
  file: popFiles[track.id],
}))

/** 旧歌单独立编排，新增曲目不会悄悄改变用户已有的播放顺序。 */
export const tracks = [...samples.map(t => ({ ...t, artist: null })), ...popTracks]
export const lists = samples.map((t, i) => ({
  ...t,
  genre: ['电子', '轻节拍', '氛围', '极简'][i],
  ids: [0, 1, 2].map((j) => samples[(i + j) % samples.length].id),
}))
/** 离线内置画报演示片资源（经 Metro 静态引用，确保断网/冷启亦可 100% 体验视频播放器）。 */
export const sampleVideoAsset: number = require('../../assets/mock/video/horizon.mp4')
export const sampleVideos = buildOfflineSampleVideos(sampleVideoAsset)
registerOfflineSampleVideos(sampleVideos)

export const catalog = { photos, articles, lists }
export function useCatalog<K extends keyof typeof catalog>(kind: K) {
  return useQuery<(typeof catalog)[K]>({
    queryKey: ['sample', kind],
    queryFn: async () => catalog[kind],
    initialData: catalog[kind],
    // 内置样本不依赖网络，离线时仍须允许读取。
    networkMode: 'always',
    staleTime: Infinity,
  })
}
