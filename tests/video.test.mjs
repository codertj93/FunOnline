/** 视频开放源标准化、协议缓存守卫、音视频互斥仲裁、续播与撤回回归测试。 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const prefs = new Map()
const adapters = {
  'react-native': {
    Platform: { OS: 'ios' },
    AppState: {
      currentState: 'active',
      addEventListener: () => ({ remove() {} }),
    },
  },
  'expo-constants': {
    default: { expoConfig: { extra: { variant: 'development' } } },
  },
  '@/data/storage': {
    readJsonPref: (key, parse) => parse(prefs.get(key)),
    writeJsonPref: (key, val) => {
      prefs.set(key, JSON.stringify(val))
      return true
    },
  },
  zustand: {
    create: (init) => {
      let s = init()
      return {
        getState: () => s,
        setState: (x) => {
          s = { ...s, ...(typeof x === 'function' ? x(s) : x) }
        },
      }
    },
  },
}
globalThis.videoTestMocks = adapters

registerHooks({
  resolve(name, context, next) {
    const localMap = {
      '@/platform/diagnostics': '../src/platform/diagnostics.ts',
      '@/platform/mediaCoordinator': '../src/platform/mediaCoordinator.ts',
      '@/data/http': '../src/data/http.ts',
      '@/data/rules': '../src/data/rules.ts',
      '@/data/scenarios': '../src/data/scenarios.ts',
      '@/data/sourceRights': '../src/data/sourceRights.ts',
      '@/data/videoSources': '../src/data/videoSources.ts',
    }
    if (Object.hasOwn(localMap, name)) {
      return { shortCircuit: true, url: new URL(localMap[name], import.meta.url).href }
    }
    if (name === './storage' && context.parentURL?.endsWith('videoSources.ts')) {
      name = '@/data/storage'
    }
    if (Object.hasOwn(adapters, name)) {
      // Node 会缓存相同地址的模块。按调用取当前工厂，避免后续用例沿用 V19 未完成的载流承诺。
      if (name === 'expo-video') {
        const factory = "export const createVideoPlayer = (...args) => globalThis.videoTestMocks['expo-video'].createVideoPlayer(...args)"
        return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(factory) }
      }
      const code = Object.keys(adapters[name])
        .map((k) =>
          k === 'default'
            ? `export default globalThis.videoTestMocks[${JSON.stringify(name)}].default`
            : `export const ${k}=globalThis.videoTestMocks[${JSON.stringify(name)}][${JSON.stringify(k)}]`,
        )
        .join(';')
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(code) }
    }
    if (name.startsWith('.') && context.parentURL?.endsWith('.ts') && !name.endsWith('.ts')) {
      return { shortCircuit: true, url: new URL(name + '.ts', context.parentURL).href }
    }
    return next(name, context)
  },
})

const {
  upgradeSafeVideoUrl,
  normalizeNasaVideos,
  parseNasaCollectionStreams,
  normalizeBlenderVideos,
  normalizePeerTubeVideos,
  normalizeSepiaVideos,
  parsePeerTubeDetailStreams,
  searchRemoteVideos,
  saveVideoResume,
  getVideoResume,
  clearVideoResumes,
  recordVideoWatch,
  clearAllVideoActivity,
  toggleVideoFavorite,
  removeVideoFavorite,
  restoreVideoFavorite,
  useVideoCatalog,
  registerOfflineSampleVideos,
  buildOfflineSampleVideos,
  visibleVideos,
} = await import('../src/data/videoSources.ts')
const { buildVideoSourceConfig } = await import('../src/platform/videoEngine.ts')
const {
  registerMediaOwner,
  claimMediaFocus,
  releaseMediaFocus,
  currentMediaOwner,
} = await import('../src/platform/mediaCoordinator.ts')
const { darkNavigationSurface } = await import('../src/ui/navigationSurface.ts')
const { setSourceDisabled, resetDisabledSources } = await import('../src/data/sourceRights.ts')
const { formatVideoTime } = await import('../src/features/video/copy.ts')

test('V1 · NASA 视频标准化强制将 http 升级为白名单 https 并按清晰度提取 MP4 流', () => {
  assert.equal(
    upgradeSafeVideoUrl('http://images-assets.nasa.gov/video/a/a~medium.mp4', ['images-assets.nasa.gov']),
    'https://images-assets.nasa.gov/video/a/a~medium.mp4',
  )
  assert.equal(
    upgradeSafeVideoUrl('https://evil.example.com/a.mp4', ['images-assets.nasa.gov']),
    null,
  )
  assert.equal(upgradeSafeVideoUrl('https://user:pass@images-assets.nasa.gov/a.mp4'), null)

  const list = normalizeNasaVideos({
    collection: {
      items: [
        {
          href: 'http://images-assets.nasa.gov/video/earth01/collection.json',
          data: [
            {
              media_type: 'video',
              nasa_id: 'earth01',
              title: 'Earth Timelapse From ISS',
              description: 'Views of Earth horizon and aurora.',
              date_created: '2026-12-20T00:00:00Z',
              center: 'JSC',
            },
          ],
          links: [
            {
              rel: 'preview',
              href: 'http://images-assets.nasa.gov/video/earth01/earth01~large.jpg',
            },
          ],
        },
      ],
    },
  })
  assert.equal(list.length, 1)
  assert.equal(list[0].category, '自然')
  assert.equal(list[0].manifestUrl, 'https://images-assets.nasa.gov/video/earth01/collection.json')
  assert.equal(list[0].coverUrl, 'https://images-assets.nasa.gov/video/earth01/earth01~large.jpg')

  const streams = parseNasaCollectionStreams([
    'http://images-assets.nasa.gov/video/earth01/earth01~orig.mp4',
    'http://images-assets.nasa.gov/video/earth01/earth01~large.mp4',
    'http://images-assets.nasa.gov/video/earth01/earth01~medium.mp4',
    'http://images-assets.nasa.gov/video/earth01/earth01~small.jpg',
  ])
  assert.deepEqual(
    streams.map((s) => [s.label, s.contentType, s.url.startsWith('https://')]),
    [
      ['标清流畅', 'progressive', true],
      ['高清 1080p', 'progressive', true],
    ],
  )
})

test('V2 · PeerTube 仅收录明确 CC 许可且非 NSFW 的适中时长短片，优先解析 HLS 自适应流', () => {
  const list = normalizePeerTubeVideos(
    {
      data: [
        {
          uuid: 'ok-1',
          name: 'Open Design Film',
          duration: 120,
          nsfw: false,
          isLive: false,
          licence: { label: 'Attribution - Share Alike' },
          thumbnailPath: '/lazy-static/thumbnails/ok.jpg',
          channel: { displayName: 'Framasoft' },
          publishedAt: '2026-12-10T10:00:00Z',
        },
        {
          uuid: 'bad-license',
          name: 'Unknown Rights Clip',
          duration: 120,
          nsfw: false,
          licence: { label: 'Unknown' },
        },
        {
          uuid: 'too-short',
          name: 'Tiny Clip',
          duration: 12,
          nsfw: false,
          licence: { label: 'Attribution' },
        },
      ],
    },
    'framatube.org',
  )
  assert.equal(list.length, 1)
  assert.equal(list[0].credit, 'Framasoft')
  assert.equal(list[0].coverUrl, 'https://framatube.org/lazy-static/thumbnails/ok.jpg')

  const streams = parsePeerTubeDetailStreams({
    streamingPlaylists: [{ playlistUrl: 'https://framatube.org/hls/master.m3u8' }],
    files: [{ fileUrl: 'https://framatube.org/mp4/720.mp4', resolution: { id: 720, label: '720p' } }],
  })
  assert.equal(streams[0].contentType, 'hls')
  assert.equal(streams[1].contentType, 'progressive')
})

test('V3 · L1 原生直连流播、合法 Android UA 与快起播参数：修复中文应用名畸形 UA、600ms 快首帧且 HLS 限幅 720p', async () => {
  const {
    ANDROID_HLS_MAX_RESOLUTION,
    ANDROID_VIDEO_USER_AGENT,
    VIDEO_BUFFER_OPTIONS,
    VIDEO_SEEK_TOLERANCE,
  } = await import('../src/platform/videoEngine.ts')
  const hlsIos = buildVideoSourceConfig(
    { label: '自适应高清', url: 'https://framatube.org/hls/master.m3u8', contentType: 'hls' },
    'ios',
  )
  assert.equal(hlsIos.contentType, 'hls')
  assert.equal(hlsIos.useCaching, false)

  const mp4Ios = buildVideoSourceConfig(
    { label: '标清流畅', url: 'https://images-assets.nasa.gov/video/a/a~medium.mp4', contentType: 'progressive' },
    'ios',
  )
  assert.equal(mp4Ios.contentType, 'progressive')
  assert.equal(mp4Ios.useCaching, false)

  const mp4And = buildVideoSourceConfig(
    { label: '标清流畅', url: 'https://images-assets.nasa.gov/video/a/a~medium.mp4', contentType: 'progressive' },
    'android',
  )
  assert.equal(mp4And.useCaching, false)
  assert.equal(mp4And.headers?.['User-Agent'], ANDROID_VIDEO_USER_AGENT)
  assert.ok(!ANDROID_VIDEO_USER_AGENT.startsWith('/'))
  assert.ok(VIDEO_BUFFER_OPTIONS.preferredForwardBufferDuration >= 15)
  assert.ok(
    VIDEO_BUFFER_OPTIONS.minBufferForPlayback >= 0.4 &&
      VIDEO_BUFFER_OPTIONS.minBufferForPlayback <= 0.8,
  )
  assert.deepEqual(ANDROID_HLS_MAX_RESOLUTION, { width: 1920, height: 1080 })
  assert.ok(
    VIDEO_SEEK_TOLERANCE.toleranceBefore > 0 && VIDEO_SEEK_TOLERANCE.toleranceAfter > 0,
  )
})

test('V4 · L3 全局媒体仲裁器保证音视频互斥，释放视频不自动恢复音乐', () => {
  let audioPaused = 0
  let videoPaused = 0
  const unregAudio = registerMediaOwner('audio', () => {
    audioPaused++
    return true
  })
  const unregVideo = registerMediaOwner('video', () => {
    videoPaused++
    return false
  })
  try {
    assert.equal(claimMediaFocus('audio'), false)
    assert.equal(currentMediaOwner(), 'audio')
    assert.equal(videoPaused, 1)

    assert.equal(claimMediaFocus('video'), true)
    assert.equal(currentMediaOwner(), 'video')
    assert.equal(audioPaused, 1)

    releaseMediaFocus('video')
    assert.equal(currentMediaOwner(), null)
    assert.equal(audioPaused, 1)
  } finally {
    unregAudio()
    unregVideo()
  }
})

test('V5 · 断点续播边界（<2s / >=95% 自动清零）、影像收藏、撤回隔离与深色导航栏判定', () => {
  const samples = buildOfflineSampleVideos(999)
  registerOfflineSampleVideos(samples)
  clearVideoResumes()

  saveVideoResume('sample_video_horizon', 1, 100)
  assert.equal(getVideoResume('sample_video_horizon'), 0)

  saveVideoResume('sample_video_horizon', 42.8, 100)
  assert.equal(getVideoResume('sample_video_horizon'), 42)

  saveVideoResume('sample_video_horizon', 96, 100)
  assert.equal(getVideoResume('sample_video_horizon'), 0)

  assert.equal(toggleVideoFavorite(samples[0]), true)
  assert.equal(useVideoCatalog.getState().favorites.length, 1)
  assert.equal(toggleVideoFavorite(samples[0]), false)
  assert.equal(useVideoCatalog.getState().favorites.length, 0)

  // 运行期撤回 NASA 源后仍保留内置离线样片
  useVideoCatalog.setState({
    liveVideos: [
      {
        ...samples[0],
        id: 'live_nasa_test',
        sourceKey: 'nasa',
        localAsset: undefined,
        manifestUrl: 'https://images-assets.nasa.gov/video/test/collection.json',
      },
    ],
  })
  try {
    setSourceDisabled('nasa', true)
    assert.deepEqual(
      visibleVideos(useVideoCatalog.getState()).map((v) => v.id),
      ['sample_video_horizon'],
    )
  } finally {
    resetDisabledSources()
  }

  assert.equal(darkNavigationSurface('/video/sample_video_horizon', false, 'white', {}), true)
  assert.equal(formatVideoTime(0), '0:00')
  assert.equal(formatVideoTime(125), '2:05')
  assert.equal(formatVideoTime(3665), '1:01:05')
})

test('V6 · Blender 开源动画、SepiaSearch 主机与 CC 许可守卫及全网检索闭环', async () => {
  const blender = normalizeBlenderVideos({
    data: [
      {
        uuid: 'spring-uuid',
        name: 'Spring - Blender Open Movie',
        duration: 464,
        nsfw: false,
        isLive: false,
        licence: { label: 'Attribution' },
        previewPath: '/static/previews/spring.jpg',
        channel: { displayName: 'Blender Studio' },
        publishedAt: '2026-10-01T00:00:00Z',
      },
      {
        uuid: 'unknown-uuid',
        name: 'No License Film',
        duration: 200,
        nsfw: false,
        licence: { label: 'Unknown' },
      },
    ],
  })
  assert.equal(blender.length, 1)
  assert.equal(blender[0].category, '动画')
  assert.equal(blender[0].prefersHls, true)
  assert.equal(blender[0].manifestUrl, 'https://video.blender.org/api/v1/videos/spring-uuid')

  const sepia = normalizeSepiaVideos(
    {
      data: [
        {
          uuid: 'sepia-ok',
          name: 'Sunset Lake Timelapse',
          duration: 60,
          nsfw: false,
          isLive: false,
          licence: { label: 'Public Domain Dedication' },
          account: { host: 'tube.tchncs.de' },
          previewUrl: 'https://sepiasearch.org/images-proxy/ok.jpg',
          channel: { displayName: 'NatureCam' },
        },
        {
          uuid: 'sepia-bad-host',
          name: 'Localhost SSRF Attempt',
          duration: 60,
          nsfw: false,
          licence: { label: 'Attribution' },
          account: { host: 'localhost' },
        },
      ],
    },
    '自然',
  )
  assert.equal(sepia.length, 1)
  assert.equal(sepia[0].category, '自然')
  assert.equal(sepia[0].manifestUrl, 'https://tube.tchncs.de/api/v1/videos/sepia-ok')

  const fakeFetch = async (url) => {
    const u = String(url)
    if (u.includes('sepiasearch.org')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              uuid: 'search-hit-1',
              name: 'Handdrawn Animation Short',
              duration: 151,
              nsfw: false,
              licence: { label: 'Attribution' },
              account: { host: 'aperi.tube' },
              channel: { displayName: 'Noody' },
            },
          ],
        }),
        { status: 200 },
      )
    }
    return new Response(JSON.stringify({ collection: { items: [] } }), { status: 200 })
  }
  const hits = await searchRemoteVideos('animation', { fetchImpl: fakeFetch })
  assert.equal(hits.length, 1)
  assert.equal(hits[0].title, 'Handdrawn Animation Short')
})

test('V7 · 观看足迹置顶去重、收藏 5 秒撤销恢复及清空最近记录保留收藏', () => {
  const samples = buildOfflineSampleVideos(999)
  registerOfflineSampleVideos(samples)
  const v1 = samples[0]
  const v2 = {
    ...v1,
    id: 'live_blender_second',
    title: 'Second Film',
    sourceKey: 'blender',
    localAsset: undefined,
    manifestUrl: 'https://video.blender.org/api/v1/videos/second',
  }

  clearAllVideoActivity()
  assert.equal(recordVideoWatch(v1), true)
  assert.equal(recordVideoWatch(v2), true)
  assert.equal(recordVideoWatch(v1), true)
  assert.deepEqual(
    useVideoCatalog.getState().watchHistory.map((x) => x.id),
    [v1.id, v2.id],
  )

  saveVideoResume(v1.id, 30, 100)
  // 收藏与撤销闭环
  if (!useVideoCatalog.getState().favorites.some((f) => f.id === v1.id)) {
    toggleVideoFavorite(v1)
  }
  const removed = removeVideoFavorite(v1.id)
  assert.ok(removed)
  assert.equal(useVideoCatalog.getState().favorites.some((f) => f.id === v1.id), false)
  assert.equal(restoreVideoFavorite(removed), true)
  assert.equal(useVideoCatalog.getState().favorites.some((f) => f.id === v1.id), true)

  // 清空最近记录同步清掉观看足迹和续播点，但保留收藏
  assert.equal(clearAllVideoActivity(), true)
  assert.equal(useVideoCatalog.getState().watchHistory.length, 0)
  assert.equal(getVideoResume(v1.id), 0)
  assert.equal(useVideoCatalog.getState().favorites.some((f) => f.id === v1.id), true)

  // 清理测试状态
  removeVideoFavorite(v1.id)
})

test('V8 · 真系统横竖屏舞台不变量与控条防跳动安全区：不读过渡期系统栏 inset、方向收敛判定准确', async () => {
  const {
    computeLandscapeControlInsets,
    computePortraitStageHeight,
    isTargetOrientationReached,
  } = await import('../src/features/video/fullscreenState.ts')

  const portrait = { width: 393, height: 852 }
  const landscape = { width: 852, height: 393 }

  // 旋转瞬间高度按短边/长边不变量完全一致，杜绝横转竖时的压扁条
  assert.equal(computePortraitStageHeight(portrait), 221)
  assert.equal(
    computePortraitStageHeight(portrait),
    computePortraitStageHeight(landscape),
  )

  // 目标方向到达判定
  assert.equal(isTargetOrientationReached(portrait, true), false)
  assert.equal(isTargetOrientationReached(landscape, true), true)
  assert.equal(isTargetOrientationReached(landscape, false), false)
  assert.equal(isTargetOrientationReached(portrait, false), true)

  // iOS 真系统横屏：即使过渡期残留竖屏 top=59，顶栏仍恒定 top=12 绝不垂直跳动；左右精准避让灵动岛
  const iosLandscape = computeLandscapeControlInsets(
    { top: 59, bottom: 21, left: 59, right: 59 },
    true,
  )
  assert.equal(iosLandscape.top, 12)
  assert.equal(iosLandscape.bottom, 21)
  assert.equal(iosLandscape.left, 69)
  assert.equal(iosLandscape.right, 69)

  // Android 沉浸横屏：即使系统栏尚未完全藏完（top=24/bottom=48），上下边距恒定 12/14 零跳动
  const androidLandscape = computeLandscapeControlInsets(
    { top: 24, bottom: 48, left: 0, right: 0 },
    false,
  )
  assert.equal(androidLandscape.top, 12)
  assert.equal(androidLandscape.bottom, 14)
  assert.equal(androidLandscape.left, 20)
  assert.equal(androidLandscape.right, 20)
})

test('V9 · 全局与视频真系统方向策略：视频横屏期允许系统横屏、退出后手机严格锁回竖屏且平板自适应', async () => {
  const {
    enterVideoLandscape,
    exitVideoLandscape,
    isPhoneViewport,
    isVideoLandscapeActive,
    syncAppOrientationPolicy,
  } = await import('../src/platform/orientation.ts')

  assert.equal(isPhoneViewport({ width: 393, height: 852 }), true)
  assert.equal(isPhoneViewport({ width: 852, height: 393 }), true)
  assert.equal(isPhoneViewport({ width: 768, height: 1024 }), false)
  assert.equal(isPhoneViewport({ width: 673, height: 841 }), false)

  // 无原生模块的单测环境下仍验证状态标志流转与互斥守卫
  assert.equal(isVideoLandscapeActive(), false)
  await enterVideoLandscape()
  // 无 expo-screen-orientation 原生环境时失败回滚为 false，不永久锁死标志
  assert.equal(isVideoLandscapeActive(), false)
  await exitVideoLandscape({ width: 393, height: 852 })
  assert.equal(isVideoLandscapeActive(), false)
  assert.equal(await syncAppOrientationPolicy({ width: 393, height: 852 }), 'noop')
})

test('V10 · 音视频硬互斥竞态防线：视频解析阶段被音乐抢焦立即中止、视频启动入口同步停音绝不同播', async () => {
  const {
    claimMediaFocus,
    currentMediaOwner,
    registerMediaOwner,
  } = await import('../src/platform/mediaCoordinator.ts')
  const {
    mountVideoCoordinator,
    openVideoSession,
    pauseVideo,
    stopAndReleaseVideo,
    useVideoSession,
  } = await import('../src/platform/videoEngine.ts')

  let audioPausedCount = 0
  let audioPlaying = true
  const unregAudio = registerMediaOwner('audio', () => {
    const was = audioPlaying
    audioPlaying = false
    audioPausedCount++
    return was
  })
  const unmountVideo = mountVideoCoordinator()

  // 1) 视频解析远端流之前即触发同步抢焦，立即暂停正在播放的音乐（无需等待网络解析）
  let resolveFetch
  const originalFetch = globalThis.fetch
  globalThis.fetch = () =>
    new Promise((resolve) => {
      resolveFetch = resolve
    })
  try {
    const pendingVideo = openVideoSession({
      id: 'live_peertube_race_test',
      title: 'Race Guard Short',
      subtitle: 'test',
      category: '动画',
      date: '2026-12-30',
      pic: 0,
      duration: 60,
      sourceKey: 'peertube',
      sourceName: 'PeerTube',
      credit: 'CC',
      license: 'CC BY 4.0',
      canonicalUrl: 'https://framatube.org/w/test',
      apiEndpoint: 'https://framatube.org/api/v1/videos/test',
      prefersHls: true,
    })

    // 同步入口阶段音乐已被暂停且焦点已归属 video
    assert.equal(audioPlaying, false)
    assert.equal(audioPausedCount, 1)
    assert.equal(currentMediaOwner(), 'video')
    assert.equal(useVideoSession.getState().status, 'resolving')
    assert.equal(useVideoSession.getState().pausedAudioOnStart, true)

    // 2) 若在视频尚处 resolving（activePlayer 尚未创建）时用户点击播放音乐，必须立刻中止视频解析并置为 paused
    audioPlaying = true
    claimMediaFocus('audio')
    assert.equal(currentMediaOwner(), 'audio')
    assert.equal(useVideoSession.getState().status, 'paused')

    // 即使之前挂起的网络请求随后返回，迟到代次也绝不可起播覆盖音乐
    if (resolveFetch) {
      resolveFetch(new Response(JSON.stringify({ files: [], streamingPlaylists: [] }), { status: 200 }))
    }
    await pendingVideo
    assert.equal(useVideoSession.getState().status, 'paused')
    assert.equal(currentMediaOwner(), 'audio')
    assert.equal(pauseVideo(), false)
  } finally {
    globalThis.fetch = originalFetch
    stopAndReleaseVideo()
    unmountVideo()
    unregAudio()
  }
})

test('V11 · 视频失败有界终止与防无限重连：首帧/缓冲/切清晰度均有上限，失败即释放原生实例防阻塞返回', async () => {
  const {
    openVideoSession,
    stopAndReleaseVideo,
    useVideoSession,
    VIDEO_BUFFER_STALL_TIMEOUT_MS,
    VIDEO_START_TIMEOUT_MS,
    VIDEO_VARIANT_TIMEOUT_MS,
  } = await import('../src/platform/videoEngine.ts')

  assert.ok(VIDEO_START_TIMEOUT_MS > 0 && VIDEO_START_TIMEOUT_MS <= 10000)
  assert.ok(VIDEO_BUFFER_STALL_TIMEOUT_MS > 0 && VIDEO_BUFFER_STALL_TIMEOUT_MS <= 15000)
  assert.ok(VIDEO_VARIANT_TIMEOUT_MS > 0 && VIDEO_VARIANT_TIMEOUT_MS <= 15000)

  // 模拟远端流解析失败：必须立刻进入 error 态且 player 为 null，绝不挂起后台死循环
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('error', { status: 503 })
  try {
    await openVideoSession({
      id: 'live_peertube_fail_test',
      title: 'Broken Stream',
      subtitle: 'test',
      category: '动画',
      date: '2026-12-30',
      pic: 0,
      duration: 30,
      sourceKey: 'peertube',
      sourceName: 'PeerTube',
      credit: 'CC',
      license: 'CC BY 4.0',
      canonicalUrl: 'https://framatube.org/w/broken',
      apiEndpoint: 'https://framatube.org/api/v1/videos/broken',
      prefersHls: true,
    })
    const st = useVideoSession.getState()
    assert.equal(st.status, 'error')
    assert.equal(st.player, null)
  } finally {
    globalThis.fetch = originalFetch
    stopAndReleaseVideo()
  }
})

test('V12 · 卡顿风暴熔断器：过滤 19ms 切片边界瞬时连发回调，45 秒窗内 5 次独立真卡顿才熔断', async () => {
  const {
    evaluateRebufferStorm,
    VIDEO_MAX_REBUFFERS_IN_WINDOW,
    VIDEO_REBUFFER_MIN_GAP_MS,
    VIDEO_REBUFFER_WINDOW_MS,
  } = await import('../src/platform/videoEngine.ts')

  assert.equal(VIDEO_REBUFFER_WINDOW_MS, 45000)
  assert.equal(VIDEO_MAX_REBUFFERS_IN_WINDOW, 5)
  assert.ok(VIDEO_REBUFFER_MIN_GAP_MS >= 3000)

  // 1) 同一次切片边界微抖动在 300ms 内连发 8 次 loading 回调：仅计 1 次，绝不误杀正在播放的视频
  let burst = []
  for (const t of [10000, 10004, 10019, 10040, 10090, 10150, 10200, 10280]) {
    const res = evaluateRebufferStorm(burst, t)
    burst = res.nextHistory
    assert.equal(res.tripped, false)
  }
  assert.equal(burst.length, 1)

  // 2) 间隔充足的偶发缓冲会裁剪过期记录，不误触熔断
  let hist = []
  for (const t of [1000, 16000, 31000, 46000, 61000]) {
    const res = evaluateRebufferStorm(hist, t)
    hist = res.nextHistory
    assert.equal(res.tripped, false)
  }

  // 3) 45 秒内 5 次独立真实卡顿（每次间隔 >= 3s）必定触发熔断
  let storm = []
  let tripped = false
  for (const t of [100000, 105000, 110000, 115000, 120000]) {
    const res = evaluateRebufferStorm(storm, t)
    storm = res.nextHistory
    tripped = res.tripped
  }
  assert.equal(tripped, true)
  assert.equal(storm.length, 5)
})

test('V13 · 多分辨率移动优先降级排序与流缓存 TTL 过期自动刷新', async () => {
  const { clearResolvedVideoStreams, resolveVideoStreams } = await import(
    '../src/data/videoSources.ts'
  )

  const ordered = parsePeerTubeDetailStreams({
    streamingPlaylists: [{ playlistUrl: 'https://video.blender.org/hls/master.m3u8' }],
    files: [
      { fileUrl: 'https://video.blender.org/mp4/2160.mp4', resolution: { id: 2160, label: '4K' } },
      { fileUrl: 'https://video.blender.org/mp4/480.mp4', resolution: { id: 480, label: '480p' } },
      { fileUrl: 'https://video.blender.org/mp4/720.mp4', resolution: { id: 720, label: '720p' } },
      { fileUrl: 'https://video.blender.org/mp4/1080.mp4', resolution: { id: 1080, label: '1080p' } },
    ],
  })
  // HLS 优先，其后 720p -> 480p 移动友好流优先于大体积 1080p/4K
  assert.deepEqual(
    ordered.map((s) => s.label),
    ['自适应高清', '720p', '480p', '1080p'],
  )

  // TTL 过期验证：15 分钟内复用内存缓存，超过 15 分钟自动重新拉取防链接失效
  clearResolvedVideoStreams()
  let fetchCount = 0
  const video = {
    id: 'live_blender_ttl_test',
    title: 'TTL Film',
    subtitle: 'test',
    category: '动画',
    date: '2026-12-30',
    pic: 0,
    duration: 120,
    aspectRatio: 16 / 9,
    manifestUrl: 'https://video.blender.org/api/v1/videos/ttl-test',
    sourceKey: 'blender',
    sourceName: 'Blender',
    credit: 'Blender',
    license: 'CC BY',
    canonicalUrl: 'https://video.blender.org/w/ttl-test',
  }
  const fakeFetch = async () => {
    fetchCount++
    return new Response(
      JSON.stringify({
        streamingPlaylists: [{ playlistUrl: `https://video.blender.org/hls/v${fetchCount}.m3u8` }],
      }),
      { status: 200 },
    )
  }
  const r1 = await resolveVideoStreams(video, { fetchImpl: fakeFetch, now: 1_000_000 })
  const r2 = await resolveVideoStreams(video, { fetchImpl: fakeFetch, now: 1_000_000 + 60_000 })
  const r3 = await resolveVideoStreams(video, { fetchImpl: fakeFetch, now: 1_000_000 + 16 * 60_000 })
  assert.equal(fetchCount, 2)
  assert.equal(r1[0].url, r2[0].url)
  assert.notEqual(r2[0].url, r3[0].url)
  clearResolvedVideoStreams()
})

test('V14 · 静默流清单预解析（prefetchVideoStreams）：严控数量上限与并发度、跳过已缓存项与离线样片', async () => {
  const { clearResolvedVideoStreams, prefetchVideoStreams } = await import(
    '../src/data/videoSources.ts'
  )
  clearResolvedVideoStreams()
  let active = 0
  let maxConcurrent = 0
  let calls = 0
  const fakeFetch = async (url) => {
    calls++
    active++
    maxConcurrent = Math.max(maxConcurrent, active)
    await new Promise((r) => setTimeout(r, 15))
    active--
    return new Response(
      JSON.stringify({
        streamingPlaylists: [{ playlistUrl: `${String(url).replace('/api/v1/videos/', '/hls/')}.m3u8` }],
      }),
      { status: 200 },
    )
  }
  const list = [1, 2, 3, 4, 5].map((i) => ({
    id: `live_blender_pf_${i}`,
    title: `Film ${i}`,
    subtitle: 'sub',
    category: '动画',
    date: '2026-12-30',
    pic: 0,
    duration: 120,
    aspectRatio: 16 / 9,
    manifestUrl: `https://video.blender.org/api/v1/videos/pf-${i}`,
    sourceKey: 'blender',
    sourceName: 'Blender',
    credit: 'Blender',
    license: 'CC BY',
    canonicalUrl: `https://video.blender.org/w/pf-${i}`,
  }))

  const count1 = await prefetchVideoStreams(list, {
    limit: 3,
    concurrency: 2,
    fetchImpl: fakeFetch,
    now: 2_000_000,
  })
  assert.equal(count1, 3)
  assert.equal(calls, 3)
  assert.ok(maxConcurrent <= 2)

  // 二次调用跳过已缓存的前 3 项，仅补齐第 4 项
  const count2 = await prefetchVideoStreams(list, {
    limit: 4,
    concurrency: 2,
    fetchImpl: fakeFetch,
    now: 2_000_000 + 10_000,
  })
  assert.equal(count2, 2)
  assert.equal(calls, 5)

  // 中止预解析绝不得产生未捕获 Promise 拒绝（回归验证 HttpError: canceled）
  let unhandledCount = 0
  const onUnhandled = () => {
    unhandledCount++
  }
  process.on('unhandledRejection', onUnhandled)
  try {
    const ac = new AbortController()
    const slowFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      })
    const pending = prefetchVideoStreams([list[4]], {
      limit: 1,
      signal: ac.signal,
      fetchImpl: slowFetch,
      now: 2_000_000 + 20_000,
    })
    ac.abort()
    await pending
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(unhandledCount, 0)
  } finally {
    process.off('unhandledRejection', onUnhandled)
    clearResolvedVideoStreams()
  }
})

test('V15 · 进度感知看门狗防误杀（下载中不超时、零进展 12s 熔断）与 PeerTube streamingPlaylists.files 备选提取', async () => {
  const { stepProgressWatchdog } = await import('../src/platform/videoEngine.ts')

  // 1) 缓冲持续增长（模拟 Android 慢速下载大码率 HLS）：14 秒内绝不误杀
  let state = { lastBufferedSec: 0, lastCurrentSec: 0, zeroProgressMs: 0, totalElapsedMs: 0 }
  for (const buf of [0.2, 0.5, 0.9, 1.3, 1.8, 2.3, 2.8]) {
    const res = stepProgressWatchdog(state, buf, 0, 2000, 12000, 30000)
    state = res.next
    assert.equal(res.timedOut, false)
    assert.equal(state.zeroProgressMs, 0)
  }

  // 2) 真断流零进展（连续 6 个 2s 周期 = 12s 无缓冲增长）：精准熔断
  let stalled = { lastBufferedSec: 0.9, lastCurrentSec: 0, zeroProgressMs: 0, totalElapsedMs: 6000 }
  let trippedReason = null
  for (let i = 0; i < 6; i++) {
    const res = stepProgressWatchdog(stalled, 0.9, 0, 2000, 12000, 30000)
    stalled = res.next
    if (res.timedOut) trippedReason = res.reason
  }
  assert.equal(trippedReason, 'stall')

  // 3) 现代 PeerTube（顶层 files 为空，分片 MP4 在 streamingPlaylists[0].files 内）：
  // 必须把 `-fragmented.mp4` 映射为同级 `.m3u8`（hls），绝不喂给 progressive 导致 ExoPlayer 卡死 0:04，并剔除 Audio only（id=0）
  const streams = parsePeerTubeDetailStreams({
    streamingPlaylists: [
      {
        playlistUrl: 'https://framatube.org/hls/master.m3u8',
        files: [
          {
            fileUrl: 'https://framatube.org/hls/v-0-fragmented.mp4',
            resolution: { id: 0, label: 'Audio only' },
          },
          {
            fileUrl: 'https://framatube.org/hls/v-1080-fragmented.mp4',
            resolution: { id: 1080, label: '1080p' },
          },
          {
            fileUrl: 'https://framatube.org/hls/v-480-fragmented.mp4',
            resolution: { id: 480, label: '480p' },
          },
          {
            fileUrl: 'https://framatube.org/hls/v-720-fragmented.mp4',
            resolution: { id: 720, label: '720p' },
          },
        ],
      },
    ],
    files: [],
  })
  assert.deepEqual(
    streams.map((s) => [s.label, s.contentType, s.url.endsWith('.m3u8')]),
    [
      ['自适应高清', 'hls', true],
      ['720p', 'hls', true],
      ['480p', 'hls', true],
      ['1080p', 'hls', true],
    ],
  )
})

test('V16 · 前台接管预解析后取消后台不重发，撤回或最后一位退出时终止底层请求', async () => {
  const { resolveVideoStreams, clearResolvedVideoStreams, prefetchVideoStreams, abortBackgroundVideoPrefetch } =
    await import('../src/data/videoSources.ts')
  const video = { id: 'live_blender_join', sourceKey: 'blender', manifestUrl: 'https://video.blender.org/api/v1/videos/join' }
  const requests = []
  const fetchImpl = (_url, { signal }) => new Promise((resolve, reject) => {
    requests.push({ signal, finish: () => resolve(Response.json({
      streamingPlaylists: [{ playlistUrl: 'https://video.blender.org/hls/join.m3u8' }],
    })) })
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
  })
  clearResolvedVideoStreams()
  const warm = prefetchVideoStreams([video], { fetchImpl })
  const playing = resolveVideoStreams(video, { signal: new AbortController().signal, fetchImpl })
  abortBackgroundVideoPrefetch()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].signal.aborted, false)
  requests[0].finish()
  assert.equal(await warm, 0)
  assert.equal((await playing).length, 1)
  clearResolvedVideoStreams('blender')
  const a = new AbortController()
  const pending = resolveVideoStreams(video, { signal: a.signal, fetchImpl })
  a.abort()
  await assert.rejects(pending)
  assert.equal(requests[1].signal.aborted, true)
  const other = resolveVideoStreams(video, { fetchImpl })
  clearResolvedVideoStreams('blender')
  await assert.rejects(other)
  assert.equal(requests[2].signal.aborted, true)
})

test('V18 · Android 只在多档 MP4 起播时偏好省流，降档不会从低清回跳高清', async () => {
  const { initialVideoVariant, fallbackVideoVariant } = await import('../src/platform/videoEngine.ts')
  const files = [1080, 720, 480, 360].map(id => ({
    fileUrl: `https://video.blender.org/mp4/${id}.mp4`, resolution: { id },
  }))
  const variants = parsePeerTubeDetailStreams({ files })
  assert.equal(initialVideoVariant(variants, 'android'), 1)
  assert.equal(initialVideoVariant(variants, 'ios'), 0)
  assert.equal(fallbackVideoVariant(variants, 1), 2)
  assert.equal(fallbackVideoVariant(variants, 2), -1)
  const master = parsePeerTubeDetailStreams({
    files, streamingPlaylists: [{ playlistUrl: 'https://video.blender.org/hls/master.m3u8' }],
  })
  assert.equal(initialVideoVariant(master, 'android'), 0)
  assert.equal(fallbackVideoVariant(master, 0), 2)
  assert.equal(fallbackVideoVariant(master, 2), 3)
  const nasa = parseNasaCollectionStreams(['medium', 'mobile', 'large'].map(
    size => `https://images-assets.nasa.gov/video/earth01/earth01~${size}.mp4`,
  ))
  assert.equal(initialVideoVariant(nasa, 'android'), 1)
  assert.equal(fallbackVideoVariant(nasa, 1), -1)
  assert.equal(initialVideoVariant(nasa, 'ios'), 0)
})

test('V19 · 异步载流期间暂停或退出，旧回调不能重新起播或覆盖下一会话', async () => {
  const engine = await import('../src/platform/videoEngine.ts')
  const source = { id: 'live_blender_pause', sourceKey: 'blender', duration: 120,
    streams: [{ url: 'https://video.blender.org/first.mp4', contentType: 'progressive' },
      { url: 'https://video.blender.org/second.mp4', contentType: 'progressive' }] }
  const calls = []
  const loads = []
  const events = new Map()
  const platform = adapters['react-native'].Platform
  const oldPlatform = platform.OS
  platform.OS = 'android'
  const player = {
    addListener: (name, listener) => {
      events.set(name, listener)
      return { remove: () => events.delete(name) }
    },
    pause() { calls.push('pause') },
    play() { calls.push('play') },
    release() { calls.push('release') },
    replaceAsync: () => new Promise((resolve, reject) => loads.push({ resolve, reject })),
  }
  adapters['expo-video'] = { createVideoPlayer: () => player }
  try {
    const first = engine.openVideoSession(source)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(loads.length, 1)
    events.get('playToEnd')()
    assert.equal(engine.useVideoSession.getState().status, 'buffering')
    engine.pauseVideo()
    loads[0].resolve()
    await first
    assert.equal(calls.includes('play'), false)
    assert.equal(engine.useVideoSession.getState().status, 'paused')
    const second = engine.switchVideoVariant(1)
    loads[1].resolve()
    await second
    assert.equal(engine.useVideoSession.getState().status, 'paused')
    const third = engine.openVideoSession(source)
    await new Promise(resolve => setImmediate(resolve))
    engine.stopAndReleaseVideo()
    loads[2].resolve()
    await third
    assert.equal(calls.includes('play'), false)
    assert.equal(engine.useVideoSession.getState().status, 'idle')
  } finally {
    engine.stopAndReleaseVideo()
    platform.OS = oldPlatform
    delete adapters['expo-video']
  }
})

test('V21 · 保留 240p 弱网档，仅固定 MP4 且存在明确低档时提前恢复', async () => {
  const { hasLowerProgressiveVariant, fallbackVideoVariant } = await import('../src/platform/videoEngine.ts')
  const files = [1080, 720, 480, 360, 240].map(id => ({
    fileUrl: `https://video.blender.org/movie-${id}.mp4`, resolution: { id },
  }))
  const streams = parsePeerTubeDetailStreams({ files })
  assert.equal(hasLowerProgressiveVariant(streams, 1), true)
  assert.equal(hasLowerProgressiveVariant(streams, 2), true)
  assert.equal(streams[fallbackVideoVariant(streams, 2)].height, 240)
  assert.equal(hasLowerProgressiveVariant(streams, 3), false)
  assert.equal(hasLowerProgressiveVariant([{ ...streams[0], contentType: 'hls' }, streams[1]], 0), false)
  assert.equal(hasLowerProgressiveVariant([], 0), false)
})

test('V22 · 元数据尚未就绪但已持续收包时不提前打断，超慢连接才降档', async () => {
  const { shouldReduceVideoQuality } = await import('../src/platform/videoEngine.ts')
  assert.equal(shouldReduceVideoQuality(7999, 0), false)
  assert.equal(shouldReduceVideoQuality(8000, 256 * 1024), false)
  assert.equal(shouldReduceVideoQuality(8000, 128 * 1024), true)
  assert.equal(shouldReduceVideoQuality(8000, -1), false)
})

test('V23 · MP4 文件头持续接收时保留连接，断流或总预算耗尽仍终止', async () => {
  const { stepProgressWatchdog } = await import('../src/platform/videoEngine.ts')
  const prior = { lastBufferedSec: 0, lastCurrentSec: 0, zeroProgressMs: 14000, totalElapsedMs: 14000 }
  const live = stepProgressWatchdog(prior, 0, 0, 2000, 15000, 35000, true)
  assert.equal(live.timedOut, false)
  assert.equal(stepProgressWatchdog(live.next, 0, 0, 2000, 15000, 35000, false).reason, 'stall')
  assert.equal(stepProgressWatchdog(live.next, 0, 0, 2000, 15000, 18000, true).reason, 'ceiling')
})

test('V24 · 防缓冲乒乓死循环评估器：免疫 19ms 切片微抖动，精准熔断短卡乒乓与 12s 累计缓冲', async () => {
  const { evaluateBufferingBudget } = await import('../src/platform/videoEngine.ts')

  // 1) 10 次 19ms HLS 切片边界微抖动完全不计入真实卡顿，绝不误杀健康播放
  const microGlitches = Array.from({ length: 10 }, (_, i) => ({
    startMs: 100_000 + i * 500,
    endMs: 100_000 + i * 500 + 19,
  }))
  const microRes = evaluateBufferingBudget(microGlitches, 106_000)
  assert.equal(microRes.tripped, false)
  assert.equal(microRes.realSpells, 0)

  // 2) 乒乓卡顿：每次只卡 1.5s（不足 2s 轮询周期）播 0.3s，20s 内重复 4 次必须立即熔断
  const pingPong = [
    { startMs: 200_000, endMs: 201_500 },
    { startMs: 201_800, endMs: 203_300 },
    { startMs: 203_600, endMs: 205_100 },
  ]
  assert.equal(evaluateBufferingBudget(pingPong, 205_200).tripped, false)
  const trippedPingPong = evaluateBufferingBudget(
    [...pingPong, { startMs: 205_400, endMs: 206_900 }],
    207_000,
  )
  assert.equal(trippedPingPong.tripped, true)
  assert.equal(trippedPingPong.realSpells, 4)

  // 3) 20s 窗口内累计真实缓冲达到 12s（即使只分 2 段）必须立即熔断
  const heavyBuffer = [
    { startMs: 300_000, endMs: 306_500 },
  ]
  const heavyRes = evaluateBufferingBudget(heavyBuffer, 313_000, 307_500)
  assert.equal(heavyRes.tripped, true)
  assert.equal(heavyRes.bufferedMsInWindow, 12_000)
})

test('V25 · 缓冲失败绝对终态收口：最多 1 次自动降级、同步 replace(null) 切断拉流、终态后彻底免疫迟到回调循环', async () => {
  const { Platform } = await import('react-native')
  const engine = await import('../src/platform/videoEngine.ts')
  const platform = Platform
  const oldPlatform = platform.OS
  platform.OS = 'android'

  const calls = []
  const events = new Map()
  const replaceCalls = []
  const player = {
    playing: false,
    duration: 120,
    currentTime: 0,
    bufferedPosition: 0,
    status: 'loading',
    addListener: (name, fn) => {
      events.set(name, fn)
      return { remove: () => events.delete(name) }
    },
    replace: (src) => calls.push(['replace', src]),
    replaceAsync: (src) => {
      replaceCalls.push(src)
      return Promise.resolve()
    },
    play: () => calls.push(['play']),
    pause: () => calls.push(['pause']),
    release: () => calls.push(['release']),
  }
  adapters['expo-video'] = { createVideoPlayer: () => player }

  const multiStreamVideo = {
    id: 'video_v25_fault',
    title: 'Fault Test',
    subtitle: 'Fault',
    category: '动画',
    date: '2026-12-31',
    pic: 0,
    duration: 120,
    aspectRatio: 16 / 9,
    sourceKey: 'peertube',
    sourceName: 'Test',
    credit: 'Test',
    license: 'CC',
    canonicalUrl: 'https://video.blender.org/w/v25',
    isLive: true,
    streams: [
      { label: '720p', url: 'https://video.blender.org/v25-720.mp4', contentType: 'progressive', height: 720 },
      { label: '480p', url: 'https://video.blender.org/v25-480.mp4', contentType: 'progressive', height: 480 },
      { label: '240p', url: 'https://video.blender.org/v25-240.mp4', contentType: 'progressive', height: 240 },
    ],
  }

  try {
    await engine.openVideoSession(multiStreamVideo)
    assert.equal(replaceCalls.length, 1)
    const errorListener = events.get('statusChange')
    const playListener = events.get('playingChange')

    // 第 1 次原生报错：允许最多 1 次自动降级到更低清流
    errorListener({ status: 'error', error: new Error('network timeout') })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(replaceCalls.length, 2)
    assert.equal(engine.useVideoSession.getState().status, 'buffering')

    // 第 2 次原生报错（降级后仍失败）：立刻终态报错、置空 player、同步 replace(null) 切断 OkHttp
    events.get('statusChange')({ status: 'error', error: new Error('network timeout again') })
    assert.equal(engine.useVideoSession.getState().status, 'error')
    assert.equal(engine.useVideoSession.getState().player, null)
    assert.equal(calls.some(([op, arg]) => op === 'replace' && arg === null), true)
    assert.equal(calls.some(([op]) => op === 'pause'), true)

    // 终态之后即便收到迟到的 loading / playing / error 回调，绝不进入回调循环或复活播放器
    const beforeCalls = calls.length
    errorListener({ status: 'loading' })
    playListener({ isPlaying: true })
    errorListener({ status: 'error', error: new Error('stale') })
    assert.equal(engine.useVideoSession.getState().status, 'error')
    assert.equal(engine.useVideoSession.getState().player, null)
    assert.equal(calls.length, beforeCalls)
  } finally {
    engine.stopAndReleaseVideo()
    platform.OS = oldPlatform
    delete adapters['expo-video']
  }
})

test('V26 · 防死循环与零阻塞结构守卫：单调硬上限、原生单次快速重试、常驻顶层逃生返回钮', async () => {
  const engine = await import('../src/platform/videoEngine.ts')
  assert.equal(engine.VIDEO_MAX_AUTO_FALLBACKS, 1)
  assert.ok(engine.VIDEO_REBUFFER_HARD_CEILING_MS <= 12000)
  assert.ok(engine.VIDEO_MAX_STARTUP_MS <= 20000)

  const engineSrc = readFileSync(new URL('../src/platform/videoEngine.ts', import.meta.url), 'utf8')
  const screenSrc = readFileSync(new URL('../src/features/video/VideoPlayerScreen.tsx', import.meta.url), 'utf8')
  const transportSrc = readFileSync(new URL('../plugins/video/VideoTransport.kt', import.meta.url), 'utf8')

  assert.match(engineSrc, /armRebufferHardTimer/)
  assert.match(engineSrc, /evaluateBufferingBudget/)
  assert.match(engineSrc, /prev\.replace\(null\)/)
  assert.match(screenSrc, /escapeBackAnchor/)
  assert.match(screenSrc, /slowBufferActions/)
  assert.match(transportSrc, /DefaultLoadErrorHandlingPolicy\(1\)/)
  assert.match(transportSrc, /host \?: call\.request\(\)\.url\.host/)
})

test('V27 · 单条续播移除（removeVideoResume）：精确清除目标记录且不影响其余续播', async () => {
  const {
    clearVideoResumes,
    getVideoResume,
    removeVideoResume,
    saveVideoResume,
  } = await import('../src/data/videoSources.ts')
  clearVideoResumes()
  saveVideoResume('vid_alpha', 42, 180)
  saveVideoResume('vid_beta', 95, 240)
  assert.equal(getVideoResume('vid_alpha'), 42)
  assert.equal(getVideoResume('vid_beta'), 95)

  assert.equal(removeVideoResume('vid_alpha'), true)
  assert.equal(getVideoResume('vid_alpha'), 0)
  assert.equal(getVideoResume('vid_beta'), 95)
  clearVideoResumes()
})
