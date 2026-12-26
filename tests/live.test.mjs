/**
 * 零密钥活数据解析、标准化、策展编排、外链白名单与离线降级单元测试
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(name, context, next) {
    if (name === './rss' && context.parentURL?.endsWith('/liveSources.ts')) {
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
  buildAudiusStreamUrl,
  buildCuratedEditions,
  editionSlot,
  inferPhotoTags,
  normalizeAudiusTracks,
  normalizeBingPhotos,
  normalizeHitokotoEssay,
  normalizePicsumPhotos,
  normalizeRssArticles,
  parseContentPrefs,
  rankPhotosByMood,
  shouldShowSkeleton,
  stableSlug,
} = await import('../src/data/liveSources.ts')
const { allowedURL } = await import('../src/data/rules.ts')
const { readingList } = await import('../src/features/news/model.ts')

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

  // readingList 将活数据置于内置样本前，同时按 kindHint 正确归入「摄影」「随笔」分段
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
  // 全离线回落本地 4 期样板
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

  // 部分在线（仅壁纸成功，文章与音乐暂缺时自动以本地样板补位）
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
  // 首次冷启无缓存正在拉取 -> 显示骨架
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'normal',
      sourceState: 'fallback',
      refreshing: true,
      hasDomainLiveItems: false,
    }),
    true,
  )
  // 已有本地缓存时后台静默刷新 -> 不清空画面、不闪骨架
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'normal',
      sourceState: 'cached',
      refreshing: true,
      hasDomainLiveItems: true,
    }),
    false,
  )
  // 在线态手动下拉刷新 -> 保留当前内容、走刷新指示器
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'normal',
      sourceState: 'live',
      refreshing: true,
      hasDomainLiveItems: true,
    }),
    false,
  )
  // 联网失败或离线回落（refreshing=false）-> 立即结束骨架，展示本地样板
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'normal',
      sourceState: 'fallback',
      refreshing: false,
      hasDomainLiveItems: false,
    }),
    false,
  )
  // 离线演练态绝不卡在骨架屏
  assert.equal(
    shouldShowSkeleton({
      scenarioMode: 'offline',
      sourceState: 'fallback',
      refreshing: true,
      hasDomainLiveItems: false,
    }),
    false,
  )
  // 加载中演练态始终展示专属骨架屏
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

  // 非法值或清空阅读源数组时自动安全回落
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
  assert.equal(editionSlot(new Date(2026, 11, 26, 8, 30).getTime()), 0) // 晨刊
  assert.equal(editionSlot(new Date(2026, 11, 26, 14, 0).getTime()), 1) // 午刊
  assert.equal(editionSlot(new Date(2026, 11, 26, 19, 45).getTime()), 2) // 晚刊
  assert.equal(editionSlot(new Date(2026, 11, 26, 23, 10).getTime()), 3) // 夜刊
  assert.equal(editionSlot(new Date(2026, 11, 26, 3, 0).getTime()), 3) // 凌晨夜刊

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
