/**
 * 零密钥活数据解析、标准化、策展编排、缓存新鲜度（E05）、分域增量发布（E06）、
 * 偏好/快照故障归账（E03/E22）、题材去误判（PV07）、逐源权利矩阵（E18）与 ID 防碰撞（E19）单元测试
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const livePrefStore = new Map()
const failWriteKeys = new Set()
let registeredRemoteTracks = []
let trackedSelectors

const liveMocks = {
  react: {
    useMemo: (fn) => fn(),
  },
  zustand: {
    create: (init) => {
      let state = init()
      const useStore = (selector) => {
        if (selector) trackedSelectors?.push(selector)
        return selector ? selector(state) : state
      }
      useStore.getState = () => state
      useStore.setState = (next) => {
        state = { ...state, ...(typeof next === 'function' ? next(state) : next) }
      }
      return useStore
    },
  },
  './catalog': {
    art: [1, 2, 3, 4, 5],
    photos: [
      { id: 'tram', title: '雨夜电车', tags: ['城市'], date: '2026-12-01', pic: 0, save: true },
    ],
    articles: [
      { id: 'tram', title: '旧文', channel: '设计', date: '2026-12-01', pic: 0, url: null, body: '正文' },
    ],
    tracks: [
      { id: 'city-in-the-rearview', title: '样板曲', artist: '画报', pic: 0, seconds: 120, file: 1 },
    ],
  },
  './editions': {
    editions: [
      { photo: 'tram', article: 'tram', track: 'city-in-the-rearview' },
    ],
    editionTracks: ['city-in-the-rearview'],
  },
  './library': {
    value: (key) => livePrefStore.get(key),
    persist: (key, val) => {
      if (failWriteKeys.has(key)) throw Error(`WRITE_FAILED:${key}`)
      livePrefStore.set(key, val)
    },
  },
  './localTracks': {
    findTrack: id => registeredRemoteTracks.find(track => track.id === id),
    isRemoteTrack: track => track.isRemote === true,
    setRemoteTracks: (tracks) => {
      registeredRemoteTracks = tracks
    },
  },
  './visits': {
    useRecents: (selector) => selector({ visits: [], songs: [] }),
  },
}

liveMocks['./visits'].useRecents.getState = () => ({ visits: [], songs: [] })
globalThis.__liveTestMocks = liveMocks

const runtime = { extra: { variant: 'development' } }
globalThis.__sourceRuntime = runtime
registerHooks({
  resolve(name, context, next) {
    if (name === 'expo-constants') return {
      shortCircuit: true, url: 'data:text/javascript,export default {expoConfig: globalThis.__sourceRuntime}'
    }
    if (name === './sourceRights' || name === '@/data/sourceRights') return {
      shortCircuit: true, url: new URL('../src/data/sourceRights.ts', import.meta.url).href,
    }
    if (name === './rss' && (context.parentURL?.endsWith('/liveSources.ts') || context.parentURL?.includes('/live.ts'))) {
      return {
        shortCircuit: true,
        url: new URL('../src/data/rss.ts', import.meta.url).href,
      }
    }
    if (name === './http' && context.parentURL?.endsWith('/liveSources.ts')) {
      return {
        shortCircuit: true,
        url: new URL('../src/data/http.ts', import.meta.url).href,
      }
    }
    if (name === './liveSources' && context.parentURL?.includes('/live.ts')) {
      return {
        shortCircuit: true,
        url: new URL('../src/data/liveSources.ts', import.meta.url).href,
      }
    }
    if (name === './storage' && context.parentURL?.includes('/live.ts')) {
      return {
        shortCircuit: true,
        url: new URL('../src/data/storage.ts', import.meta.url).href,
      }
    }
    if (name === './rules') {
      return {
        shortCircuit: true,
        url: new URL('../src/data/rules.ts', import.meta.url).href,
      }
    }
    if (name === './scenarios' && context.parentURL?.includes('/live.ts')) {
      return {
        shortCircuit: true,
        url: new URL('../src/data/scenarios.ts', import.meta.url).href,
      }
    }
    if (name === '@/platform/diagnostics') {
      return {
        shortCircuit: true,
        url: new URL('../src/platform/diagnostics.ts', import.meta.url).href,
      }
    }
    if (
      (name === './library' && (context.parentURL?.includes('/live.ts') || context.parentURL?.includes('/storage.ts'))) ||
      (Object.hasOwn(liveMocks, name) &&
        (context.parentURL?.includes('/live.ts') || context.parentURL?.includes('/storage.ts')))
    ) {
      const mod = liveMocks[name]
      const code = Object.keys(mod)
        .map((k) => `export const ${k} = globalThis.__liveTestMocks[${JSON.stringify(name)}][${JSON.stringify(k)}];`)
        .join('\n')
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(code),
      }
    }
    return next(name, context)
  },
})

const {
  decodeHtmlEntities,
  extractFirstImage,
  htmlToPlainText,
  normalizeHttpsUrl,
  parseFeedXml,
} = await import('../src/data/rss.ts')
const {
  SOURCE_RIGHTS,
  buildAudiusStreamUrl,
  buildCuratedEditions,
  editionSlot,
  fetchAllLiveSources,
  inferPhotoTags,
  isSourceSaveAllowed,
  normalizeAudiusTracks,
  normalizeBingPhotos,
  normalizeHitokotoEssay,
  normalizePicsumPhotos,
  normalizeRssArticles,
  parseContentPrefs,
  rankPhotosByMood,
  resetDisabledSources,
  setSourceDisabled,
  shouldShowSkeleton,
  stableSlug,
  todayDateKey,
} = await import('../src/data/liveSources.ts')
const { allowedURL, filtered } = await import('../src/data/rules.ts')
const { readingList } = await import('../src/features/news/model.ts')
const { faultCount, resetFaults } = await import('../src/platform/diagnostics.ts')

const SAFE_SQLITE_ID = /^[a-zA-Z0-9_-]{1,96}$/

test('LIVE-01 · RSS 2.0 与 Atom 解析正确提取标题、安全链接、封面图并清洗 HTML/脚本', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
    <channel>
      <item>
        <title><![CDATA[雨后街角的光影 &amp; 建筑]]></title>
        <link>http://www.toodaylab.com/84314</link>
        <dc:creator>吴诗源</dc:creator>
        <pubDate>Sat, 26 Dec 2026 04:29:48 +0000</pubDate>
        <category><![CDATA[设计]]></category>
        <description>&lt;p&gt;第一段文字。&lt;script&gt;alert(1)&lt;/script&gt;&lt;/p&gt;&lt;p&gt;&lt;img src="//files.toodaylab.com/2026/12/cover.jpg"/&gt;&lt;/p&gt;&lt;p&gt;第二段文字。查看全文&lt;/p&gt;</description>
      </item>
    </channel>
  </rss>`
  const items = parseFeedXml(xml, '2026-12-26', 5)
  assert.equal(items.length, 1)
  assert.equal(items[0].title, '雨后街角的光影 & 建筑')
  assert.equal(items[0].link, 'https://www.toodaylab.com/84314')
  assert.equal(items[0].author, '吴诗源')
  assert.equal(items[0].date, '2026-12-26')
  assert.equal(items[0].imageUrl, 'https://files.toodaylab.com/2026/12/cover.jpg')
  assert.doesNotMatch(items[0].body, /alert|<script|查看全文/)
  assert.match(items[0].body, /第一段文字/)
  assert.match(items[0].body, /第二段文字/)

  const atom = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <title>Atom 测试文章</title>
      <link rel="alternate" href="https://sspai.com/post/12345" />
      <published>2026-12-26T08:00:00Z</published>
      <summary><![CDATA[<p>简洁正文</p>]]></summary>
    </entry>
  </feed>`
  const atomItems = parseFeedXml(atom, '2026-12-26', 5)
  assert.equal(atomItems.length, 1)
  assert.equal(atomItems[0].link, 'https://sspai.com/post/12345')
  assert.equal(atomItems[0].body, '简洁正文')
})

test('LIVE-02 · HTML 实体解码、图片提取与危险 URL 拦截', () => {
  assert.equal(decodeHtmlEntities('A &amp; B &#34;C&#34; &#x2014; D'), 'A & B "C" — D')
  assert.equal(normalizeHttpsUrl('javascript:alert(1)'), null)
  assert.equal(normalizeHttpsUrl('https://user:pass@sspai.com/post/1'), null)
  assert.equal(normalizeHttpsUrl('//files.toodaylab.com/a.jpg'), 'https://files.toodaylab.com/a.jpg')
  assert.equal(
    extractFirstImage('<img src="https://x.com/pixel.gif"/><img src="https://s3.ifanr.com/hero.jpg"/>'),
    'https://s3.ifanr.com/hero.jpg',
  )
  assert.equal(
    htmlToPlainText('<p>正文</p><p>#欢迎关注爱范儿官方微信公众号：爱范儿</p>'),
    '正文',
  )
})

test('LIVE-03 · Bing 与 Picsum 壁纸标准化生成合法 SQLite ID 与中文署名标签', () => {
  const bing = normalizeBingPhotos(
    {
      images: [
        {
          startdate: '20261226',
          url: '/th?id=OHR.DerbyshireSnow_ZH-CN_1920x1080.jpg',
          urlbase: '/th?id=OHR.DerbyshireSnow_ZH-CN',
          title: '雪后峰区国家公园',
          copyright: '峰区国家公园，英格兰 (© Pete Rowbottom/Getty Images)',
        },
      ],
    },
    '2026-12-26',
  )
  assert.equal(bing.length, 1)
  assert.match(bing[0].id, SAFE_SQLITE_ID)
  assert.equal(bing[0].date, '2026-12-26')
  assert.equal(bing[0].sourceName, 'Bing 每日一图')
  assert.match(bing[0].credit ?? '', /Pete Rowbottom/)
  assert.ok(bing[0].imageUrl?.startsWith('https://www.bing.com/'))
  assert.ok(bing[0].tags.includes('自然'))

  const picsum = normalizePicsumPhotos(
    [
      {
        id: '1015',
        author: 'Alexey Topolyanskiy',
        url: 'https://unsplash.com/photos/6g0KJWnBhZY',
      },
    ],
    '2026-12-26',
  )
  assert.equal(picsum.length, 1)
  assert.equal(picsum[0].id, 'live_picsum_1015')
  assert.match(picsum[0].id, SAFE_SQLITE_ID)
  assert.equal(picsum[0].credit, 'Alexey Topolyanskiy')
  assert.equal(picsum[0].imageUrl, 'https://picsum.photos/id/1015/1080/1440')
  assert.ok(inferPhotoTags('海边灯塔与浪花').includes('海岸'))
  assert.ok(inferPhotoTags('东京雨夜街角建筑').includes('城市'))
})

test('LIVE-04 · 爱范儿/少数派 RSS 与一言短笺标准化均带版权署名与有效 ID', () => {
  const xml = `<rss version="2.0"><channel><item>
    <title>复古黑胶音响设计赏析</title>
    <link>https://www.ifanr.com/1702585</link>
    <image>https://s3.ifanr.com/cover.jpg</image>
    <description><![CDATA[<p>一场关于声学与工业设计的回潮。</p>]]></description>
  </item></channel></rss>`
  const articles = normalizeRssArticles(xml, 'ifanr', '爱范儿', '2026-12-26', 4)
  assert.equal(articles.length, 1)
  assert.match(articles[0].id, SAFE_SQLITE_ID)
  assert.equal(articles[0].sourceName, '爱范儿')
  assert.equal(articles[0].imageUrl, 'https://s3.ifanr.com/cover.jpg')
  assert.equal(articles[0].kindHint, 'photography')

  const essay = normalizeHitokotoEssay(
    [
      { hitokoto: '花有重开日，人无再少年。', from: '劝酒', from_who: '陈著' },
      { hitokoto: '花有重开日，人无再少年。', from: '劝酒', from_who: '陈著' },
      { hitokoto: '人间有味是清欢。', from: '浣溪沙', from_who: '苏轼' },
    ],
    '2026-12-26',
  )
  assert.ok(essay)
  assert.equal(essay.id, 'live_hitokoto_20261226')
  assert.match(essay.id, SAFE_SQLITE_ID)
  assert.equal(essay.kindHint, 'essay')
  assert.match(essay.body, /苏轼/)
  assert.equal(essay.body.split('花有重开日').length - 1, 1)

  const merged = readingList(
    [
      ...articles,
      essay,
      { id: 'tram', title: '旧文', channel: '设计' },
      { id: 'groove', title: '黑胶', channel: '设计' },
    ],
    1,
  )
  assert.equal(merged[0].id, articles[0].id)
  const essays = readingList(
    [
      ...articles,
      essay,
      { id: 'tram', title: '旧文', channel: '设计' },
      { id: 'groove', title: '黑胶', channel: '设计' },
    ],
    2,
  )
  assert.equal(essays[0].id, essay.id)
})

test('LIVE-05 · Audius 曲目标准化过滤超长混音与不可流播项，拼接零密钥流媒体直链', () => {
  const list = normalizeAudiusTracks(
    {
      data: [
        {
          id: 'pyrZMVG',
          title: 'LoFi-Jazz-III',
          duration: 168,
          genre: 'Lo-Fi',
          is_streamable: true,
          user: { name: 'ChiefDijon' },
          artwork: { '480x480': 'https://cdn.example.com/art.jpg' },
          permalink: '/chiefdijon/lofi-jazz-iii',
        },
        {
          id: 'tooLongMix',
          title: '2 Hour DJ Set',
          duration: 7200,
          is_streamable: true,
        },
        {
          id: 'blockedTrack',
          title: 'Unavailable',
          duration: 180,
          is_streamable: false,
        },
      ],
    },
    10,
  )
  assert.equal(list.length, 1)
  assert.equal(list[0].id, 'live_audius_pyrZMVG')
  assert.match(list[0].id, SAFE_SQLITE_ID)
  assert.equal(list[0].streamUrl, buildAudiusStreamUrl('pyrZMVG'))
  assert.equal(list[0].canonicalUrl, 'https://audius.co/chiefdijon/lofi-jazz-iii')
  assert.equal(stableSlug('seed'), stableSlug('seed'))
})

test('LIVE-06 · 每日画报编排在全量在线、部分缺域与全离线三种场景下均零空窗', () => {
  const fallback = [
    { photo: 'tram', article: 'tram', track: 'city-in-the-rearview', coverTitle: '雨夜电车' },
    { photo: 'glass', article: 'light', track: 'funky-pop', coverTitle: '落日标本' },
    { photo: 'fern', article: 'leaf', track: 'morning-light', coverTitle: '一片叶子' },
    { photo: 'record', article: 'groove', track: 'bouncing', coverTitle: '唱片侧面' },
  ]
  const offline = buildCuratedEditions({
    livePhotos: [],
    liveArticles: [],
    liveTracks: [],
    fallbackEditions: fallback,
    dateKey: '2026-12-26',
  })
  assert.equal(offline.length, 4)
  assert.equal(offline[0].photo, 'tram')
  assert.equal(offline[0].isLive, false)

  const partial = buildCuratedEditions({
    livePhotos: [
      {
        id: 'live_bing_1',
        title: '雪原晨曦',
        tags: ['自然'],
        date: '2026-12-26',
        pic: 0,
        save: true,
        imageUrl: 'https://www.bing.com/1.jpg',
        isLive: true,
      },
    ],
    liveArticles: [],
    liveTracks: [],
    fallbackEditions: fallback,
    dateKey: '2026-12-26',
  })
  assert.equal(partial.length, 4)
  assert.equal(partial[0].photo, 'live_bing_1')
  assert.equal(partial[0].article, 'tram')
  assert.equal(partial[0].track, 'city-in-the-rearview')
  assert.equal(partial[0].coverTitle, '雪原晨曦')
})

test('LIVE-07 · 外链白名单精确放行开放来源 HTTPS 域名，严格拦截伪造与非安全协议', () => {
  for (const ok of [
    'https://docs.expo.dev/versions/latest/sdk/audio/',
    'https://sspai.com/post/121563',
    'https://www.ifanr.com/1702585',
    'https://www.toodaylab.com/84314',
    'https://hitokoto.cn/',
    'https://audius.co/chiefdijon/lofi-jazz-iii',
  ]) {
    assert.ok(allowedURL(ok), ok)
  }
  for (const bad of [
    'http://sspai.com/post/121563',
    'https://sspai.com.evil.com/post/1',
    'https://evil.com/https://sspai.com',
    'javascript:alert(1)',
  ]) {
    assert.ok(!allowedURL(bad), bad)
  }
})

test('LIVE-08 · 骨架屏状态机：首次冷启联网与加载演练展示骨架，有缓存/离线/刷新绝不闪白', () => {
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'normal',
      sourceState: 'fallback',
      refreshing: true,
      hasDomainLiveItems: false,
    }),
    true,
  )
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'normal',
      sourceState: 'cached',
      refreshing: true,
      hasDomainLiveItems: true,
    }),
    false,
  )
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'normal',
      sourceState: 'live',
      refreshing: true,
      hasDomainLiveItems: true,
    }),
    false,
  )
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'normal',
      sourceState: 'fallback',
      refreshing: false,
      hasDomainLiveItems: false,
    }),
    false,
  )
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'offline',
      sourceState: 'fallback',
      refreshing: true,
      hasDomainLiveItems: false,
    }),
    false,
  )
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'loading',
      sourceState: 'live',
      refreshing: false,
      hasDomainLiveItems: true,
    }),
    true,
  )
})

test('LIVE-09 · 本机内容偏好解析兜底、至少保留 1 个阅读源与壁纸题材重排', () => {
  const defaults = parseContentPrefs(undefined)
  assert.equal(defaults.wallpaperMood, 'all')
  assert.equal(defaults.musicVibe, 'lofi')
  assert.equal(defaults.articleSources.length, 4)

  const recovered = parseContentPrefs(
    JSON.stringify({
      wallpaperMood: 'invalid',
      musicVibe: 'jazz',
      articleSources: [],
    }),
  )
  assert.equal(recovered.wallpaperMood, 'all')
  assert.equal(recovered.musicVibe, 'jazz')
  assert.equal(recovered.articleSources.length, 4)

  const ranked = rankPhotosByMood(
    [
      { id: 'a', title: '山', tags: ['自然'], date: '2026-12-26', pic: 0, save: true },
      { id: 'b', title: '桥', tags: ['城市', '建筑'], date: '2026-12-26', pic: 1, save: true },
      { id: 'c', title: '海', tags: ['海岸'], date: '2026-12-26', pic: 2, save: true },
    ],
    '城市',
  )
  assert.equal(ranked[0].id, 'b')
  const natureRanked = rankPhotosByMood(ranked, '自然')
  assert.deepEqual(
    natureRanked.slice(0, 2).map((p) => p.id),
    ['a', 'c'],
  )
})

test('LIVE-10 · 每日四时段刊期划分与画报封面按时段及换一批偏移轮换', () => {
  assert.equal(editionSlot(new Date(2026, 11, 26, 8, 30).getTime()), 0)
  assert.equal(editionSlot(new Date(2026, 11, 26, 14, 0).getTime()), 1)
  assert.equal(editionSlot(new Date(2026, 11, 26, 19, 45).getTime()), 2)
  assert.equal(editionSlot(new Date(2026, 11, 26, 23, 10).getTime()), 3)
  assert.equal(editionSlot(new Date(2026, 11, 26, 3, 0).getTime()), 3)

  const photos = Array.from({ length: 10 }, (_, i) => ({
    id: `p${i}`,
    title: `画报图${i}`,
    tags: ['自然'],
    date: '2026-12-26',
    pic: i % 15,
    save: true,
    isLive: true,
  }))
  const articles = Array.from({ length: 10 }, (_, i) => ({
    id: `a${i}`,
    title: `文章${i}`,
    channel: '设计',
    date: '2026-12-26',
    pic: i % 15,
    url: null,
    body: '正文',
    isLive: true,
  }))
  const tracks = Array.from({ length: 8 }, (_, i) => ({
    id: `t${i}`,
    audiusId: `aud${i}`,
    title: `曲目${i}`,
    artist: 'Artist',
    pic: i % 15,
    seconds: 180,
    streamUrl: `https://api.audius.co/v1/tracks/aud${i}/stream?app_name=FunOnline`,
    isRemote: true,
  }))
  const fb = [{ photo: 'lake', article: 'sound', track: 'saturn-1', coverTitle: '兜底' }]

  const morning = buildCuratedEditions({
    livePhotos: photos,
    liveArticles: articles,
    liveTracks: tracks,
    fallbackEditions: fb,
    dateKey: '2026-12-26',
    slotIndex: 0,
    exploreOffset: 0,
  })
  const afternoon = buildCuratedEditions({
    livePhotos: photos,
    liveArticles: articles,
    liveTracks: tracks,
    fallbackEditions: fb,
    dateKey: '2026-12-26',
    slotIndex: 1,
    exploreOffset: 0,
  })
  const rotated = buildCuratedEditions({
    livePhotos: photos,
    liveArticles: articles,
    liveTracks: tracks,
    fallbackEditions: fb,
    dateKey: '2026-12-26',
    slotIndex: 1,
    exploreOffset: 1,
  })
  assert.notEqual(morning[0].photo, afternoon[0].photo)
  assert.notEqual(afternoon[0].photo, rotated[0].photo)
  assert.notEqual(morning[0].article, afternoon[0].article)
})

test('N1 · 纯文本末尾附带多层转义链接时不泄漏标签，保留正文与比较符', () => {
  const anchor = '<a href="https://sspai.com/post/121577" target="_blank">查看全文</a>'
  let markup = anchor
  for (let level = 0; level <= 3; level++) {
    assert.equal(htmlToPlainText('本周推荐、[ ...' + markup), '本周推荐…')
    markup = markup.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&#34;')
  }
  assert.equal(htmlToPlainText('1 &lt; 2 且 3 &gt; 2，&lt;a href="x"&gt;此处&lt;/a&gt;。'), '1 < 2 且 3 > 2，此处。')
  assert.equal(htmlToPlainText('结尾。&lt;a href=&#34;https://sspai.com/p'), '结尾。')
  assert.equal(htmlToPlainText('段一&lt;br/&gt;段二&amp;lt;script&amp;gt;bad()&amp;lt;/script&amp;gt;'), '段一\n段二')
})

test('N1 · 根据清洗后的文字选择内容，长文保留段落和尾句', () => {
  const body = '首段。' + '完整内容。'.repeat(430) + '尾句。'
  const [item] = parseFeedXml('<rss><item><title>标题</title><description>' +
    '&lt;img src="https://example.com/p.jpg"&gt;'.repeat(100) + '短摘要</description>' +
    '<content:encoded><![CDATA[<p>' + body + '</p>]]></content:encoded></item></rss>', '2026-12-26')
  assert.equal(item.body, body)
  assert.equal(item.imageUrl, 'https://example.com/p.jpg')
  assert.equal(htmlToPlainText('第一句话。第二句话开始。', 10), '第一句话。…')
})

test('PV07 · 低置信度关键词与 Picsum 摄影不虚构城市/静物/自然标签，仅出现在全部中', () => {
  // 裸「夜」与裸「光」不再误判为城市/静物；未知标题返回空标签 []
  assert.deepEqual(inferPhotoTags('极光之夜'), [])
  assert.deepEqual(inferPhotoTags('光与夜'), [])
  assert.deepEqual(inferPhotoTags('未知静谧瞬间'), [])
  // 海边灯塔不应因「塔」落入城市分类
  const coastTags = inferPhotoTags('海边灯塔与浪花')
  assert.ok(coastTags.includes('海岸'))
  assert.ok(!coastTags.includes('城市'))

  const picsum = normalizePicsumPhotos(
    [
      { id: '1', author: 'Alejandro Escamilla', url: 'https://unsplash.com/photos/1' },
      { id: '2', author: 'Paul Jarvis', url: 'https://unsplash.com/photos/2' },
    ],
    '2026-12-27',
  )
  assert.equal(picsum.length, 2)
  for (const photo of picsum) {
    assert.deepEqual(photo.tags, [])
    assert.match(photo.title, /^摄影精选 · /)
    assert.doesNotMatch(photo.title, /城市切片|静物素描/)
  }
  // 仅在「全部」(category='') 出现，不污染「城市」「静物」「自然」
  assert.equal(filtered(picsum, '', '', false).length, 2)
  assert.equal(filtered(picsum, '城市', '', false).length, 0)
  assert.equal(filtered(picsum, '静物', '', false).length, 0)
  assert.equal(filtered(picsum, '自然', '', false).length, 0)
})

test('E18 · 逐源权利矩阵完备，撤回禁用后壁纸 save 置为 false 且跳过网络拉取', async () => {
  const keys = ['bing', 'picsum', 'toodaylab', 'ifanr', 'sspai', 'hitokoto', 'audius']
  for (const key of keys) {
    const entry = SOURCE_RIGHTS[key]
    assert.ok(entry, `missing SOURCE_RIGHTS.${key}`)
    assert.equal(typeof entry.preview, 'boolean')
    assert.equal(typeof entry.save, 'boolean')
    assert.equal(typeof entry.stream, 'boolean')
    assert.equal(entry.background, false)
    assert.equal(entry.withdrawable, true)
    assert.equal(entry.verified, false)
  }

  try {
    assert.equal(isSourceSaveAllowed('bing'), true)
    setSourceDisabled('bing', true)
    assert.equal(isSourceSaveAllowed('bing'), false)

    const photos = normalizeBingPhotos(
      {
        images: [
          {
            startdate: '20261227',
            url: '/th?id=OHR.Test_1920x1080.jpg',
            title: '峰区雪景',
            copyright: '峰区 (© Author)',
          },
        ],
      },
      '2026-12-27',
    )
    assert.equal(photos.length, 1)
    assert.equal(photos[0].save, false)

    // 被撤回源在 fetchAllLiveSources 中直接跳过网络请求
    const requestedUrls = []
    await fetchAllLiveSources(Date.now(), {
      fetchImpl: async (url) => {
        requestedUrls.push(String(url))
        return new Response('{}', { status: 404 })
      },
    })
    assert.ok(!requestedUrls.some((u) => u.includes('bing.com')))
    assert.ok(requestedUrls.some((u) => u.includes('picsum.photos')))
  } finally {
    resetDisabledSources()
    assert.equal(isSourceSaveAllowed('bing'), true)
  }
})

test('E19 · normalizeAudiusTracks 对异常字符原始 ID 附加稳定哈希防碰撞，正常 ID 保持历史兼容', () => {
  const tracks = normalizeAudiusTracks(
    {
      data: [
        {
          id: 'normal_ID-1',
          title: 'Normal Track',
          duration: 180,
          is_streamable: true,
        },
        {
          id: 'trk/1',
          title: 'Slash Track',
          duration: 180,
          is_streamable: true,
        },
        {
          id: 'trk?1',
          title: 'Question Track',
          duration: 180,
          is_streamable: true,
        },
        {
          id: '!!!',
          title: 'Symbols Only',
          duration: 180,
          is_streamable: true,
        },
      ],
    },
    10,
  )
  assert.equal(tracks.length, 4)
  assert.equal(tracks[0].id, 'live_audius_normal_ID-1')
  assert.notEqual(tracks[1].id, tracks[2].id)
  assert.equal(tracks[1].id, `live_audius_trk1_${stableSlug('trk/1')}`)
  assert.equal(tracks[2].id, `live_audius_trk1_${stableSlug('trk?1')}`)
  assert.equal(tracks[3].id, `live_audius_${stableSlug('!!!')}`)
  for (const t of tracks) {
    assert.match(t.id, SAFE_SQLITE_ID)
  }
})

test('E05 · 冷启命中同日同时段同偏好 30 分钟内缓存零请求；超期/跨日/跨段/未来时间/偏好变更触发刷新；强刷始终请求', async () => {
  livePrefStore.clear()
  failWriteKeys.clear()
  const baseNow = new Date(2026, 11, 27, 14, 15, 0).getTime() // 午刊 slot 1
  const dateKey = todayDateKey(baseNow)
  const slot = editionSlot(baseNow)
  const prefs = parseContentPrefs(undefined)
  const cachedPhoto = {
    id: 'live_bing_20261227_abc',
    title: '午后山谷',
    tags: ['自然'],
    date: dateKey,
    pic: 0,
    save: true,
    imageUrl: 'https://www.bing.com/a.jpg',
    isLive: true,
  }
  const cachePrefsKey = `${prefs.wallpaperMood}|${prefs.musicVibe}|${[...prefs.articleSources].sort().join(',')}`
  livePrefStore.set(
    'liveCache',
    JSON.stringify({
      version: 1,
      fetchedAt: baseNow - 60_000, // 1 分钟前
      dateKey,
      slotIndex: slot,
      prefsKey: cachePrefsKey,
      domainFetchedAt: { photos: baseNow - 60_000, articles: null, tracks: null },
      photos: [cachedPhoto],
      articles: [],
      tracks: [],
      sources: { photos: ['Bing 每日一图'], articles: [], tracks: [] },
    }),
  )

  const liveMod = await import(`../src/data/live.ts?e05_${Date.now()}`)
  assert.equal(liveMod.useLiveStore.getState().sourceState, 'cached')
  assert.equal(liveMod.isCacheFresh(liveMod.useLiveStore.getState(), baseNow), true)

  // 1. 新鲜缓存：冷启 refreshLiveContent(false) 零网络请求
  let netCalls = 0
  const freshOk = await liveMod.refreshLiveContent(false, false, {
    now: baseNow,
    fetchImpl: async () => {
      netCalls++
      return new Response('{}', { status: 200 })
    },
  })
  assert.equal(freshOk, true)
  assert.equal(netCalls, 0)

  // 2. 陈旧条件逐一验证：超 30 分钟 / 跨日 / 跨段 / 未来时间 / 偏好变更
  const baseState = liveMod.useLiveStore.getState()
  assert.equal(liveMod.isCacheFresh(baseState, baseNow + 31 * 60 * 1000), false) // > 30min
  assert.equal(liveMod.isCacheFresh(baseState, baseNow + 24 * 60 * 60 * 1000), false) // 跨日
  assert.equal(liveMod.isCacheFresh(baseState, new Date(2026, 11, 27, 18, 0, 0).getTime()), false) // 跨段(晚刊)
  assert.equal(
    liveMod.isCacheFresh({ ...baseState, fetchedAt: baseNow + 120_000 }, baseNow),
    false,
  ) // 未来时间
  assert.equal(
    liveMod.isCacheFresh({ ...baseState, prefs: { ...prefs, musicVibe: 'jazz' } }, baseNow),
    false,
  ) // 偏好变更

  // 3. 超过 30 分钟触发真实刷新
  let staleFetchCalls = 0
  const staleOk = await liveMod.refreshLiveContent(false, false, {
    now: baseNow + 31 * 60 * 1000,
    fetchAllImpl: async (ts, opts) => {
      staleFetchCalls++
      const t = ts ?? baseNow + 31 * 60 * 1000
      opts?.onDomainReady?.({
        domain: 'photos',
        fetchedAt: t,
        dateKey,
        items: [{ ...cachedPhoto, id: 'live_bing_20261227_new', title: '新山谷' }],
        sources: ['Bing 每日一图'],
        ok: true,
      })
      return {
        fetchedAt: t,
        dateKey,
        domainFetchedAt: { photos: t, articles: null, tracks: null },
        photos: [{ ...cachedPhoto, id: 'live_bing_20261227_new', title: '新山谷' }],
        articles: [],
        tracks: [],
        sources: { photos: ['Bing 每日一图'], articles: [], tracks: [] },
      }
    },
  })
  assert.equal(staleOk, true)
  assert.equal(staleFetchCalls, 1)

  // 4. 手动强制刷新即使仍在新鲜窗口内也发起真实请求
  let forceCalls = 0
  await liveMod.refreshLiveContent(true, false, {
    now: baseNow + 31 * 60 * 1000 + 5000,
    fetchAllImpl: async (ts) => {
      forceCalls++
      const t = ts ?? Date.now()
      return {
        fetchedAt: t,
        dateKey,
        domainFetchedAt: { photos: t, articles: null, tracks: null },
        photos: [cachedPhoto],
        articles: [],
        tracks: [],
        sources: { photos: ['Bing 每日一图'], articles: [], tracks: [] },
      }
    },
  })
  assert.equal(forceCalls, 1)
})

test('E06 · 图片先返回时立即增量发布不等待挂起音乐；失败域时间戳保持旧值；旧 generation 零提交', async () => {
  livePrefStore.clear()
  failWriteKeys.clear()
  const oldTime = new Date(2026, 11, 27, 10, 0, 0).getTime()
  const newTime = new Date(2026, 11, 27, 14, 0, 0).getTime()
  const dateKey = todayDateKey(newTime)
  const oldArticle = {
    id: 'live_sspai_old',
    title: '旧文章',
    channel: '科技',
    date: dateKey,
    pic: 0,
    url: 'https://sspai.com/post/1',
    body: '旧正文',
    isLive: true,
  }
  const oldTrack = {
    id: 'live_audius_old1',
    audiusId: 'old1',
    title: '旧曲目',
    artist: 'Artist',
    pic: 0,
    seconds: 180,
    sourceName: 'Audius 开放音乐',
    license: 'Audius',
  }
  livePrefStore.set(
    'liveCache',
    JSON.stringify({
      version: 1,
      fetchedAt: oldTime,
      dateKey,
      slotIndex: 0,
      prefsKey: 'all|lofi|hitokoto,ifanr,sspai,toodaylab',
      domainFetchedAt: { photos: oldTime, articles: oldTime, tracks: oldTime },
      photos: [],
      articles: [oldArticle],
      tracks: [oldTrack],
      sources: { photos: [], articles: ['少数派'], tracks: ['Audius 开放音乐'] },
    }),
  )

  const liveMod = await import(`../src/data/live.ts?e06_${Date.now()}`)
  let releaseTracks
  const tracksGate = new Promise((resolve) => {
    releaseTracks = resolve
  })
  const freshPhoto = {
    id: 'live_bing_fast',
    title: '极速壁纸',
    tags: ['自然'],
    date: dateKey,
    pic: 1,
    save: true,
    imageUrl: 'https://www.bing.com/fast.jpg',
    isLive: true,
  }

  // 启动刷新：图片 20ms 返回，文章失败，音乐挂起
  const refreshPromise = liveMod.refreshLiveContent(true, false, {
    now: newTime,
    fetchAllImpl: async (_ts, opts) => {
      await new Promise((r) => setTimeout(r, 20))
      opts?.onDomainReady?.({
        domain: 'photos',
        fetchedAt: newTime + 20,
        dateKey,
        items: [freshPhoto],
        sources: ['Bing 每日一图'],
        ok: true,
      })
      opts?.onDomainReady?.({
        domain: 'articles',
        fetchedAt: newTime + 30,
        dateKey,
        items: [],
        sources: [],
        ok: false,
      })
      await tracksGate
      opts?.onDomainReady?.({
        domain: 'tracks',
        fetchedAt: newTime + 500,
        dateKey,
        items: [],
        sources: [],
        ok: false,
      })
      return {
        fetchedAt: newTime + 20,
        dateKey,
        domainFetchedAt: { photos: newTime + 20, articles: null, tracks: null },
        photos: [freshPhoto],
        articles: [],
        tracks: [],
        sources: { photos: ['Bing 每日一图'], articles: [], tracks: [] },
      }
    },
  })

  // 等待图片域先行结算，此时音乐域仍在挂起！
  await new Promise((r) => setTimeout(r, 45))
  const mid = liveMod.useLiveStore.getState()
  assert.equal(mid.livePhotos[0]?.id, 'live_bing_fast')
  assert.equal(mid.domainFetchedAt.photos, newTime + 20)
  assert.equal(mid.refreshing, true)
  // 失败域（articles）与未完成域（tracks）必须保留旧内容和旧时间戳
  assert.equal(mid.liveArticles[0]?.id, 'live_sspai_old')
  assert.equal(mid.domainFetchedAt.articles, oldTime)
  assert.equal(mid.liveTracks[0]?.id, 'live_audius_old1')
  assert.equal(mid.domainFetchedAt.tracks, oldTime)

  releaseTracks()
  const ok = await refreshPromise
  assert.equal(ok, true)
  const done = liveMod.useLiveStore.getState()
  assert.equal(done.refreshing, false)
  assert.equal(done.domainFetchedAt.photos, newTime + 20)
  assert.equal(done.domainFetchedAt.articles, oldTime)
  assert.equal(done.domainFetchedAt.tracks, oldTime)

  // 过时代次（generation A 挂起，generation B 先完成，generation A 迟到返回）：提交次数严格为 0
  let releaseStaleGen
  const staleGenGate = new Promise((resolve) => {
    releaseStaleGen = resolve
  })
  const genA = liveMod.refreshLiveContent(true, false, {
    now: newTime + 1000,
    fetchAllImpl: async (_ts, opts) => {
      await staleGenGate
      opts?.onDomainReady?.({
        domain: 'photos',
        fetchedAt: newTime + 1000,
        dateKey,
        items: [{ ...freshPhoto, id: 'live_bing_stale_gen', title: '过时代次图' }],
        sources: ['Stale'],
        ok: true,
      })
      return {
        fetchedAt: newTime + 1000,
        dateKey,
        domainFetchedAt: { photos: newTime + 1000, articles: null, tracks: null },
        photos: [{ ...freshPhoto, id: 'live_bing_stale_gen', title: '过时代次图' }],
        articles: [],
        tracks: [],
        sources: { photos: ['Stale'], articles: [], tracks: [] },
      }
    },
  })

  const genB = liveMod.refreshLiveContent(true, false, {
    now: newTime + 2000,
    fetchAllImpl: async (_ts, opts) => {
      opts?.onDomainReady?.({
        domain: 'photos',
        fetchedAt: newTime + 2000,
        dateKey,
        items: [{ ...freshPhoto, id: 'live_bing_latest_gen', title: '最新代次图' }],
        sources: ['Bing 每日一图'],
        ok: true,
      })
      return {
        fetchedAt: newTime + 2000,
        dateKey,
        domainFetchedAt: { photos: newTime + 2000, articles: null, tracks: null },
        photos: [{ ...freshPhoto, id: 'live_bing_latest_gen', title: '最新代次图' }],
        articles: [],
        tracks: [],
        sources: { photos: ['Bing 每日一图'], articles: [], tracks: [] },
      }
    },
  })

  assert.equal(await genB, true)
  assert.equal(liveMod.useLiveStore.getState().livePhotos[0]?.id, 'live_bing_latest_gen')
  releaseStaleGen()
  assert.equal(await genA, false)
  // 旧代次迟到响应严禁覆盖 B 的最新结果
  assert.equal(liveMod.useLiveStore.getState().livePhotos[0]?.id, 'live_bing_latest_gen')
  assert.equal(liveMod.useLiveStore.getState().domainFetchedAt.photos, newTime + 2000)
})

test('E03 / E22 · contentPrefs 与 remoteSnapshots 写失败不假成功且按域记录故障码', async () => {
  livePrefStore.clear()
  failWriteKeys.clear()
  resetFaults()

  const liveMod = await import(`../src/data/live.ts?e03_${Date.now()}`)
  const samplePhoto = {
    id: 'live_bing_snap_1',
    title: '海湾清晨',
    tags: ['自然'],
    date: '2026-12-27',
    pic: 0,
    save: true,
    imageUrl: 'https://www.bing.com/snap.jpg',
    isLive: true,
  }
  liveMod.useLiveStore.setState({ livePhotos: [samplePhoto] })

  // 1. contentPrefs 写失败：返回 false、记 prefsWrite、不改内存 prefs
  failWriteKeys.add('contentPrefs')
  const beforePrefs = liveMod.useLiveStore.getState().prefs
  const prefOk = liveMod.updateContentPrefs({ wallpaperMood: '自然', musicVibe: 'jazz' })
  assert.equal(prefOk, false)
  assert.equal(faultCount('prefsWrite'), 1)
  assert.deepEqual(liveMod.useLiveStore.getState().prefs, beforePrefs)
  assert.equal(livePrefStore.has('contentPrefs'), false)

  // 2. remoteSnapshots 写失败：返回 false、记 liveCache、不污染内存 snapshots
  failWriteKeys.add('remoteSnapshots')
  const snapOk = liveMod.rememberRemoteFavorite('photos', samplePhoto.id)
  assert.equal(snapOk, false)
  assert.equal(faultCount('liveCache'), 1)
  assert.equal(liveMod.useLiveStore.getState().snapshots.photos[samplePhoto.id], undefined)

  // 3. 恢复可写后两者正常持久化
  failWriteKeys.clear()
  assert.equal(liveMod.updateContentPrefs({ wallpaperMood: '自然' }), true)
  assert.equal(liveMod.useLiveStore.getState().prefs.wallpaperMood, '自然')
  assert.equal(liveMod.rememberRemoteFavorite('photos', samplePhoto.id), true)
  assert.equal(liveMod.useLiveStore.getState().snapshots.photos[samplePhoto.id]?.title, '海湾清晨')
  assert.ok(Array.isArray(registeredRemoteTracks))
})

test('E05/E08/E18/E22 · 预热共享解析，候选包旧快照禁存，坏条目隔离，撤回立即隐藏', async t => {
  const { readCatalogData } = await import('../src/data/storage.ts')
  const now = new Date(2026, 11, 27, 14, 0).getTime()
  const photo = normalizePicsumPhotos([{ id: 7, author: '测试' }], todayDateKey(now))[0]
  const prefs = parseContentPrefs(undefined)
  const cache = {
    version: 1, fetchedAt: now, dateKey: todayDateKey(now), slotIndex: editionSlot(now),
    prefsKey: [prefs.wallpaperMood, prefs.musicVibe, [...prefs.articleSources].sort().join(',')].join('|'),
    photos: [photo, { ...photo, tags: 42 }, { ...photo, id: 'local_1234' }],
    articles: [{ id: 'live_ifanr_bad', title: '坏字段', body: [] }],
    tracks: [{ id: 'live_audius_a', audiusId: 'b', title: '错配', artist: '乙', pic: 1, seconds: 180 }],
    sources: { photos: [42, 'Picsum · Unsplash'] },
  }
  livePrefStore.clear()
  runtime.extra.variant = 'preview'
  try {
    livePrefStore.set('liveCache', JSON.stringify(cache))
    livePrefStore.set('remoteSnapshots', JSON.stringify({ photos: { [photo.id]: photo, bad: photo } }))
    readCatalogData('liveCache', true)
    readCatalogData('remoteSnapshots', true)
    livePrefStore.clear()
    const mod = await import('../src/data/live.ts?preview')
    const state = mod.useLiveStore.getState()
    assert.deepEqual(state.livePhotos, [{ ...photo, save: false }])
    assert.deepEqual(state.liveArticles, [])
    assert.deepEqual(state.liveTracks, [])
    assert.deepEqual(state.sources.photos, ['Picsum · Unsplash'])
    assert.deepEqual(Object.keys(state.snapshots.photos), [photo.id])
    assert.equal(state.snapshots.photos[photo.id].save, false)
    assert.equal(mod.isCacheFresh({ ...state, domainFetchedAt: {
      photos: now, articles: now - 1800000, tracks: null,
    } }, now), false)
    assert.equal(readCatalogData('liveCache'), null)
    setSourceDisabled('picsum', true)
    assert.equal(mod.useLiveStore.getState().livePhotos.length, 0)
    assert.ok(!mod.useLivePhotos(true).some(item => item.id === photo.id))
    assert.equal(isSourceSaveAllowed('bing'), false)
  } finally {
    runtime.extra.variant = 'development'
    resetDisabledSources()
    livePrefStore.clear()
  }

  for (const size of [0, 24, 100]) {
    const raw = JSON.stringify({ ...cache, photos: Array(size).fill(photo) })
    livePrefStore.set('liveCache', raw)
    const measure = fn => {
      const samples = []
      for (let round = 0; round < 9; round++) {
        const start = performance.now()
        for (let i = 0; i < 20; i++) fn()
        samples.push(performance.now() - start)
      }
      return samples.sort((a, b) => a - b)[4].toFixed(2)
    }
    const baseline = measure(() => { JSON.parse(raw); JSON.parse(raw) })
    const shared = measure(() => { readCatalogData('liveCache', true); readCatalogData('liveCache') })
    t.diagnostic(`E08 合成目录 ${size} 张，每组 20 轮中位数，重复解析 ${baseline} ms，共享解析 ${shared} ms`)
  }
  livePrefStore.clear()
})

test('E19 · 同源重复去重，异常 Picsum 键不会映射到同名合法照片', () => {
  const rows = normalizePicsumPhotos([{ id: '42' }, { id: 42 }, { id: '4/2' }, { id: 'x'.repeat(85) }], '2026-12-27')
  assert.deepEqual(rows.map(row => row.id), ['live_picsum_42'])
})

test('E11 · 普通分段不订阅收藏快照，来源列表仅订阅自身类型', async () => {
  const live = await import('../src/data/live.ts?subscriptions')
  const state = live.useLiveStore.getState()
  for (const [kind, hook] of [['photos', live.useLivePhotos], ['articles', live.useLiveArticles]]) {
    for (const include of [false, true]) {
      const selectors = []
      trackedSelectors = selectors
      try {
        hook(include)
      } finally {
        trackedSelectors = undefined
      }
      assert.ok(selectors.length > 0)
      for (const changed of ['photos', 'articles', 'tracks']) {
        const next = { ...state, snapshots: { ...state.snapshots, [changed]: {} } }
        const invalidated = selectors.some(select => !Object.is(select(state), select(next)))
        assert.equal(invalidated, include && kind === changed)
      }
    }
  }
})

test('RSS 动图防闪守卫 · 优先跳过轮播 GIF 取静态配图，全站 RemoteImage 默认禁止自动播动图', async () => {
  const { extractFirstImage } = await import('../src/data/rss.ts')
  const { readFileSync } = await import('node:fs')

  const mixedHtml = `
    <p><img src="//files.toodaylab.com/2026/12/mcfans_00.gif" /></p>
    <p><img src="//files.toodaylab.com/2026/12/mcfans_01.jpg" /></p>
  `
  assert.equal(
    extractFirstImage(mixedHtml),
    'https://files.toodaylab.com/2026/12/mcfans_01.jpg',
  )

  const gifOnlyHtml = '<p><img src="https://files.toodaylab.com/only.gif?v=1" /></p>'
  assert.equal(
    extractFirstImage(gifOnlyHtml),
    'https://files.toodaylab.com/only.gif?v=1',
  )

  const remoteImageSrc = readFileSync(new URL('../src/ui/RemoteImage.tsx', import.meta.url), 'utf8')
  assert.match(remoteImageSrc, /autoplay\s*=\s*false/)
  assert.match(remoteImageSrc, /autoplay=\{autoplay\}/)

  const windowSrc = readFileSync(new URL('../src/ui/Window.tsx', import.meta.url), 'utf8')
  assert.match(windowSrc, /prev\.width === width &&[\s\S]*prev\.h === h/)
})
