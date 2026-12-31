/**
 * 媒体故障注入、存图取消与预算（E07）、O(1) 曲目索引（E10）、
 * 播放总预算与冷启部分恢复（E14）、本地音频导入安全与清理故障码（E16/E22）回归测试。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const tracks = ['a', 'b', 'c'].map((id) => ({ id, title: id, file: id }))
const engines = []
let audioLoads = 0
let rejectSource
let onState
let historySnapshot
let snapshot,
  grants = 0,
  permit = false,
  writes = 0
const staged = []
let embedded
let setAudioModeHook = null
let assetDownloadHook = null
let mediaCreateHook = null
let remoteDownloadHook = null
let fsGetInfoHook = null
let fsDeleteHook = null
let fsCopyHook = null
let fsHeadHook = null
let permissionHook = null
const extraPrefs = new Map()
const JPEG_HEAD = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]).toString('base64')
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64')

const adapters = {
  'expo-file-system': {
    File: class MockExpoFile {
      write() {}
    },
  },
  'expo-document-picker': {
    getDocumentAsync: async () => ({ canceled: true, assets: [] }),
  },
  'expo-file-system/legacy': {
    cacheDirectory: 'file:///cache/',
    documentDirectory: 'file:///sandbox/Documents/',
    StorageAccessFramework: {
      requestDirectoryPermissionsAsync: async () => ({ granted: false }),
      readDirectoryAsync: async () => [],
    },
    makeDirectoryAsync: async () => {},
    getInfoAsync: async (uri) => {
      if (fsGetInfoHook) return fsGetInfoHook(uri)
      return { exists: true, size: 1024 }
    },
    readAsStringAsync: async (uri) => {
      if (fsHeadHook) return fsHeadHook(uri)
      return JPEG_HEAD
    },
    copyAsync: async ({ from, to }) => {
      if (fsCopyHook) return fsCopyHook({ from, to })
      staged.push(to)
      if (from === 'broken') throw Error('full')
    },
    deleteAsync: async (uri) => {
      if (fsDeleteHook) return fsDeleteHook(uri)
      if (staged.length > 0 && staged.at(-1) === uri) {
        staged.pop()
      }
    },
    createDownloadResumable: (uri, target) => {
      if (remoteDownloadHook) return remoteDownloadHook(uri, target)
      return {
        downloadAsync: async () => ({
          uri: target,
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        }),
        cancelAsync: async () => {},
      }
    },
    downloadAsync: async (uri, target) => ({
      uri: target,
      status: 200,
      headers: { 'Content-Type': 'image/jpeg' },
    }),
  },
  'expo-audio': {
    setAudioModeAsync: async (cfg) => {
      if (setAudioModeHook) return setAudioModeHook(cfg)
    },
    setIsAudioActiveAsync: async () => {},
    createAudioPlayer(id, options) {
      rejectSource?.(id, options)
      const p = {
        id,
        options,
        isLoaded: true,
        position: 0,
        playing: false,
        currentStatus: { playbackState: 'readyToPlay', error: null },
        play() {
          this.playing = true
        },
        pause() {
          this.playing = false
        },
        release() {
          this.released = true
        },
        setActiveForLockScreen() {},
        async seekTo(n) {
          this.position = n
        },
        addListener(_, cb) {
          this.emit = cb
        },
      }
      engines.push(p)
      return p
    },
  },
  'expo-media-library': {
    requestPermissionsAsync: async (writeOnly) => {
      if (permissionHook) return permissionHook(writeOnly)
      assert.equal(writeOnly, true)
      grants++
      return { granted: permit }
    },
    Asset: {
      async create(uri) {
        if (mediaCreateHook) await mediaCreateHook(uri)
        writes++
        if (embedded === 'rejected' || uri === 'file:///2.jpg') throw Error('storage')
      },
    },
  },
  'expo-asset': {
    Asset: {
      fromModule: (id) => ({
        downloadAsync: async () => {
          if (assetDownloadHook) return assetDownloadHook(id)
          return { localUri: embedded ?? 'file:///' + id + '.jpg', type: 'jpg' }
        },
      }),
    },
  },
  'react-native': {
    Platform: { OS: 'ios' },
    AppState: {
      currentState: 'active',
      addEventListener: (_, cb) => {
        onState = cb
        return { remove() {} }
      },
    },
  },
  '@/platform/audioMetadata': {
    extractAudioMetadataFromFile: async () => ({}),
  },
  '@/data/catalog': { art: [1, 2, 3, 4, 5], tracks },
  '@/data/localTracks': {
    allTracks: () => tracks,
    retainQueue: () => {},
    findTrack: (id) => tracks.find((t) => t.id === id),
    isLocalTrack: (t) => Boolean(t?.localUri),
    updateLocalTrackDuration: () => {},
  },
  '@/data/library': {
    value: (key) => {
      if (key === 'session') return snapshot
      if (key === 'recentHistory') return historySnapshot
      return extraPrefs.get(key)
    },
    persist: (key, v) => {
      if (key === 'session') snapshot = v
      else if (key === 'recentHistory') historySnapshot = v
      else extraPrefs.set(key, v)
    },
  },
}
globalThis.mediaMocks = adapters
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
    if (name === '@/data/storage') return {
      shortCircuit: true, url: new URL('../src/data/storage.ts', import.meta.url).href,
    }
    if (name === './library' && context.parentURL?.endsWith('/storage.ts')) name = '@/data/library'
    if (name === '@/platform/diagnostics')
      return { shortCircuit: true, url: new URL('../src/platform/diagnostics.ts', import.meta.url).href }
    if (name === '@/platform/mediaCoordinator')
      return { shortCircuit: true, url: new URL('../src/platform/mediaCoordinator.ts', import.meta.url).href }
    if (name === '@/data/scenarios')
      return {
        shortCircuit: true,
        url: new URL('../src/data/scenarios.ts', import.meta.url).href,
      }
    if (['@/data/visits', '@/data/rss', '@/data/rules'].includes(name)) {
      return { shortCircuit: true, url: new URL('../src/' + name.slice(2) + '.ts', import.meta.url).href }
    }
    // importAudio.ts 需要对接真实 localTracks.ts，player.ts 保持既有轻量替身
    if (name === '@/data/localTracks' && context.parentURL?.includes('/importAudio.ts')) {
      return { shortCircuit: true, url: new URL('../src/data/localTracks.ts', import.meta.url).href }
    }
    if (name === 'expo-audio') audioLoads++
    if (Object.hasOwn(adapters, name)) {
      const code =
        'export const {' +
        Object.keys(adapters[name]).join(',') +
        '}=globalThis.mediaMocks[' +
        JSON.stringify(name) +
        ']'
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(code),
      }
    }
    return next(name, context)
  },
})
const { useRecents, clearRecentHistory } = await import('../src/data/visits.ts')
const { faultCount, resetFaults } = await import('../src/platform/diagnostics.ts')
const { save, cancelSave, MAX_SAVE_IMAGE_BYTES, COMMIT_LANE_STUCK_MS } = await import('../src/platform/save.ts')
const { play, useSession, step, mountPlayer, seek } = await import(
  '../src/platform/player.ts'
)
test('T07 · 冷启只恢复播放快照，不加载音频引擎', () => {
  assert.equal(audioLoads, 0)
  assert.equal(useSession.getState().playing, false)
})
const tick = () => new Promise((resolve) => setImmediate(resolve))
test('W3 · save requires rights, permission, unique task and real receipt', async () => {
  assert.equal(await save(0, false), 'restricted')
  assert.equal(grants, 0)
  assert.equal(await save(0, true), 'denied')
  assert.equal(writes, 0)
  permit = true
  assert.deepEqual(await Promise.all([save(0, true), save(0, true)]), [
    'saved',
    'saved',
  ])
  assert.equal(writes, 1)
  assert.equal(await save(2, true), 'saveError')
  assert.equal(await save(1, true), 'saved')
})
test('M1–M2 · stale completions, foreground queue and paused restart', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const unmount = mountPlayer()
  play(['a', 'b', 'c'], 0)
  await tick()
  const a = engines[0]
  step(1)
  step(1)
  await tick()
  assert.equal(a.released, true)
  a.emit({ didJustFinish: true })
  assert.deepEqual(
    engines.filter((x) => x.playing).map((x) => x.id),
    ['c'],
  )
  play(['invalid'], 0)
  assert.equal(useSession.getState().order.index, 2)
  seek(9)
  engines
    .at(-1)
    .emit({ currentTime: 9, isLoaded: true, playing: true, duration: 36 })
  unmount()
  assert.ok(engines.every((x) => x.released))
  const fresh = await import('../src/platform/player.ts?restored')
  const state = fresh.useSession.getState()
  assert.equal(state.position, 9)
  assert.equal(state.order.index, 2)
  assert.equal(state.playing, false)
  assert.equal(engines.length, 2)
})
test('M2 · revoke foreground-only audio through startup and pause, preserve long tracks', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const m = await import('../src/platform/player.ts?foreground')
  const release = m.mountPlayer()
  const count = engines.length
  m.play(['a'], 0)
  onState('background')
  await tick()
  assert.equal(engines.length, count)
  assert.equal(m.useSession.getState().loading, false)
  onState('active')
  await tick()
  assert.equal(engines.length, count)
  m.toggle()
  await tick()
  const p = engines.at(-1)
  p.emit({ currentTime: 95, isLoaded: true, playing: true, duration: 130 })
  onState('inactive')
  assert.equal(p.playing, false)
  assert.equal(m.useSession.getState().playing, false)
  onState('active')
  release()
  const fresh = await import('../src/platform/player.ts?long')
  assert.equal(fresh.useSession.getState().position, 95)
  assert.equal(fresh.useSession.getState().playing, false)
})
test('W3 · different images serialize, modern Android requests no library read', async () => {
  const before = grants,
    n = writes
  Object.assign(adapters['react-native'].Platform, {
    OS: 'android',
    Version: 33,
  })
  assert.deepEqual(
    await Promise.all([save(3, true), save(4, true), save(3, true)]),
    ['saved', 'saved', 'saved'],
  )
  assert.equal(grants, before)
  assert.equal(writes, n + 2)
})

test('T06 · interruption silences the engine and cancels a pending start', async () => {
  const { selectScenario } = await import('../src/data/scenarios.ts')
  const m = await import('../src/platform/player.ts?interrupt')
  const release = m.mountPlayer()
  try {
    m.play(['a', 'b'], 0)
    await tick()
    const first = engines.at(-1)
    first.emit({ currentTime: 7, duration: 36, playing: true, isLoaded: true })
    selectScenario('audio')
    assert.equal(first.playing, false)
    assert.equal(first.released, true)
    first.emit({ didJustFinish: true })
    selectScenario('normal')
    assert.equal(m.useSession.getState().playing, false)
    assert.equal(m.useSession.getState().position, 7)
    const count = engines.length
    m.toggle()
    selectScenario('audio')
    await tick()
    assert.equal(engines.length, count)
  } finally {
    selectScenario('normal')
    release()
  }
})

test('T07 · reject duplicate ids in a persisted queue', async () => {
  snapshot = JSON.stringify({ ids: ['a', 'a'], index: 0, position: 3, mode: 0 })
  const m = await import('../src/platform/player.ts?corrupt')
  assert.deepEqual(m.useSession.getState().ids, [])
})

for (const mode of [0, 1, 2]) test(`T07 · every unavailable source is tried once in mode ${mode}`, async () => {
  const attempts = []
  rejectSource = (id) => {
    attempts.push(id)
    throw Error('unavailable')
  }
  const m = await import(`../src/platform/player.ts?failure${mode}`)
  const release = m.mountPlayer()
  try {
    m.chooseMode(mode)
    m.play(['a', 'b', 'c'], 1)
    await tick()
    assert.equal(attempts[0], 'b')
    assert.deepEqual([...attempts].sort(), ['a', 'b', 'c'])
    assert.equal(m.useSession.getState().failed, true)
    assert.equal(m.useSession.getState().loading, false)
  } finally {
    release()
    rejectSource = undefined
  }
})

test('M2 · dismissing mini player stops audio, persists hidden state, and resumes on next play', async () => {
  const m = await import('../src/platform/player.ts?dismiss')
  const release = m.mountPlayer()
  try {
    m.play(['a', 'b'], 0)
    await tick()
    const currentEngine = engines.at(-1)
    currentEngine.emit({ currentTime: 12, duration: 36, playing: true, isLoaded: true })
    assert.equal(m.useSession.getState().dismissed, false)
    assert.equal(m.useSession.getState().playing, true)

    m.dismiss()
    assert.equal(currentEngine.playing, false)
    assert.equal(currentEngine.released, true)
    assert.equal(m.useSession.getState().playing, false)
    assert.equal(m.useSession.getState().dismissed, true)

    const reopened = await import('../src/platform/player.ts?dismiss-restored')
    assert.equal(reopened.useSession.getState().dismissed, true)
    assert.equal(reopened.useSession.getState().playing, false)

    m.play(['a', 'b'], 0)
    await tick()
    assert.equal(m.useSession.getState().dismissed, false)
  } finally {
    release()
  }
})

test('T03 · 打包图片只允许合法资源名，复制或系统写入失败仍清理', async () => {
  const platform = adapters['react-native'].Platform
  const previous = { ...platform }
  Object.assign(platform, { OS: 'android', Version: 34 })
  try {
    const start = writes
    embedded = 'assets_mock_images_0'
    assert.equal(await save(31, true), 'saved')
    assert.equal(writes, start + 1)
    for (embedded of ['../unsafe', 'broken', 'rejected']) {
      assert.equal(await save(32, true), 'saveError')
      assert.deepEqual(staged, [])
    }
    assert.equal(writes, start + 2)
  } finally {
    embedded = undefined
    Object.assign(platform, previous)
  }
})

test('T07 · 队列从当前项排起，优先播放不抢播并可撤销，跨曲目旧撤销失效', async () => {
  const m = await import('../src/platform/player.ts?priority')
  const unmount = m.mountPlayer()
  try {
    m.chooseMode(0)
    m.play(['a', 'b', 'c'], 2)
    await tick()
    const engine = engines.at(-1)
    engine.emit({ isLoaded: true, playing: true, currentTime: 13, duration: 36 })
    assert.equal(useRecents.getState().songs[0].id, 'c')
    clearRecentHistory()
    engine.emit({ isLoaded: true, playing: true, currentTime: 13, duration: 36 })
    assert.deepEqual(useRecents.getState().songs, [])
    m.chooseMode(1)
    assert.equal(m.prioritize('b'), undefined)
    m.chooseMode(0)
    assert.equal(m.prioritize('not-a-track'), undefined)
    const restore = m.prioritize('b')
    assert.equal(m.current(m.useSession.getState()).id, 'c')
    assert.equal(m.useSession.getState().position, 13)
    assert.equal(engines.at(-1), engine)
    assert.equal(restore(), true)
    const stale = m.prioritize('b')
    m.step(1)
    assert.equal(m.current(m.useSession.getState()).id, 'b')
    assert.equal(stale(), false)
    clearRecentHistory()
    assert.deepEqual(useRecents.getState().songs, [])
  } finally {
    unmount()
  }
})

test('T07 · 查看伴读配乐只预备暂停队列，不能覆盖活动会话', async () => {
  const m = await import('../src/platform/player.ts?preview')
  const count = engines.length
  m.dismiss()
  m.prepare(['a', 'b', 'c'], 1)
  assert.equal(m.current(m.useSession.getState()).id, 'b')
  assert.equal(m.useSession.getState().playing, false)
  m.prepare(['a', 'c'], 0)
  assert.equal(m.current(m.useSession.getState()).id, 'b')
  assert.equal(engines.length, count)
})

test('T05 T07 · 换列表保留当前曲目和进度，异常时间不能污染快照', async () => {
  const m = await import('../src/platform/player.ts?requeue')
  const unmount = m.mountPlayer()
  try {
    m.play(['a', 'b'], 0)
    await tick()
    const engine = engines.at(-1)
    const status = { isLoaded: true, playing: true, currentTime: 12, duration: 36 }
    engine.emit(status)
    m.play(['c', 'a'], 1)
    await tick()
    assert.deepEqual(m.useSession.getState().ids, ['c', 'a'])
    assert.equal(m.useSession.getState().position, 12)
    assert.equal(engines.at(-1), engine)
    for (const currentTime of [NaN, Infinity, -2]) {
      engine.emit({ ...status, currentTime })
      assert.equal(m.useSession.getState().position, 12)
    }
    engine.emit({ ...status, currentTime: 38 })
    assert.equal(m.useSession.getState().position, 36)
  } finally {
    unmount()
  }
})

test('T07 · 原生 status.error 即时熔断不卡超时，暂停即刻同步且失效实例自动重建', async () => {
  const platform = adapters['react-native'].Platform
  const previous = { ...platform }
  Object.assign(platform, { OS: 'ios' })
  const m = await import('../src/platform/player.ts?nativeError')
  const unmount = m.mountPlayer()
  try {
    m.play(['a', 'b'], 0)
    await tick()
    const first = engines.at(-1)
    assert.equal(first.options?.keepAudioSessionActive, true)
    first.emit({ isLoaded: false, playing: false, error: 'The operation could not be completed' })
    await tick()
    assert.equal(first.released, true)
    const second = engines.at(-1)
    assert.equal(second.id, 'b')
    assert.equal(m.current(m.useSession.getState()).id, 'b')

    second.emit({ isLoaded: true, playing: true, currentTime: 5, duration: 36 })
    assert.equal(m.useSession.getState().playing, true)
    m.toggle()
    assert.equal(second.playing, false)
    assert.equal(m.useSession.getState().playing, false)

    second.isLoaded = false
    second.currentStatus = { playbackState: 'failed', error: 'reset' }
    m.toggle()
    await tick()
    const recovered = engines.at(-1)
    assert.notEqual(recovered, second)
    assert.equal(recovered.id, 'b')
    assert.equal(recovered.position, 5)
    assert.equal(recovered.playing, true)

    recovered.emit({ isLoaded: false, playing: false, error: 'device error' })
    await tick()
    const retryA = engines.at(-1)
    assert.equal(retryA.id, 'a')
    retryA.emit({ isLoaded: false, playing: false, error: 'device error' })
    await tick()
    assert.equal(m.useSession.getState().failed, true)
    assert.equal(m.useSession.getState().loading, false)
    assert.equal(m.useSession.getState().playing, false)
  } finally {
    unmount()
    Object.assign(platform, previous)
  }
})

test('T07 · 本地打包音频优先解析为磁盘 file:// URI，Android 原生资源安全回落', async () => {
  const platform = adapters['react-native'].Platform
  const previous = { ...platform }
  const savedFile = tracks[0].file
  const m = await import('../src/platform/player.ts?assetResolve')
  const unmount = m.mountPlayer()
  try {
    tracks[0].file = 101
    Object.assign(platform, { OS: 'ios' })
    embedded = 'file:///cache/ExponentAsset-track.m4a'
    m.play(['a'], 0)
    await tick()
    const iosEngine = engines.at(-1)
    assert.deepEqual(iosEngine.id, { uri: 'file:///cache/ExponentAsset-track.m4a' })
    assert.equal(iosEngine.options?.keepAudioSessionActive, true)

    m.dismiss()
    Object.assign(platform, { OS: 'android' })
    embedded = 'file:///android_res/raw/assets_mock_audio_0'
    m.play(['a'], 0)
    await tick()
    const androidEngine = engines.at(-1)
    assert.equal(androidEngine.id, 101)
    assert.equal(androidEngine.options?.keepAudioSessionActive, false)
  } finally {
    unmount()
    tracks[0].file = savedFile
    embedded = undefined
    Object.assign(platform, previous)
  }
})

test('M2 P1 · 预备、缓冲与过期回调不记收听，清空后只在明确重播时重新计入', async () => {
  const m = await import('../src/platform/player.ts?history')
  const unmount = m.mountPlayer()
  try {
    clearRecentHistory()
    m.dismiss()
    m.prepare(['a', 'b'], 0)
    assert.equal(useRecents.getState().songs.length, 0)
    m.toggle()
    await tick()
    const old = engines.at(-1)
    m.step(1)
    await tick()
    const active = engines.at(-1)
    const playing = { isLoaded: true, playing: true, currentTime: 3, duration: 90 }
    old.emit(playing)
    active.emit({ ...playing, isBuffering: true })
    assert.deepEqual(useRecents.getState().songs, [])
    active.emit(playing)
    assert.deepEqual(useRecents.getState().songs, [{ id: 'b' }])
    clearRecentHistory()
    active.emit({ ...playing, playing: false, isBuffering: true })
    active.emit(playing)
    assert.deepEqual(useRecents.getState().songs, [])
    m.toggle()
    m.toggle()
    active.emit(playing)
    assert.deepEqual(useRecents.getState().songs, [{ id: 'b' }])
  } finally {
    unmount()
  }
})

test('E07 · 远端存图取消后相册写入为 0、唯一临时文件彻底清理，且允许立即重试；已交相册等待回执', async () => {
  permit = true
  const createdTargets = []
  const deletedTargets = []
  let cancelCalls = 0

  fsDeleteHook = async (uri) => {
    deletedTargets.push(uri)
  }

  try {
    // 1. 挂起下载后主动 cancelSave：相册写入 0、调用 cancelAsync、临时文件清理、取消后可立即重试
    const src = { uri: 'https://picsum.photos/id/101/1440/1920.jpg' }
    const writesBefore = writes
    let firstAttempt = true
    remoteDownloadHook = (_uri, target) => {
      createdTargets.push(target)
      if (firstAttempt) {
        firstAttempt = false
        let rejectFn
        const p = new Promise((_res, rej) => {
          rejectFn = rej
        })
        return {
          downloadAsync: () => p,
          cancelAsync: async () => {
            cancelCalls++
            rejectFn(Error('USER_CANCELED'))
          },
        }
      }
      return {
        downloadAsync: async () => ({
          uri: target,
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        }),
        cancelAsync: async () => {},
      }
    }

    const canceledPromise = save(src, true)
    await tick()
    cancelSave(src)
    assert.equal(await canceledPromise, 'canceled')
    assert.equal(cancelCalls, 1)
    assert.equal(writes, writesBefore)
    assert.ok(deletedTargets.includes(createdTargets[0]))

    // 取消后立即重试同一资源不受旧任务阻断，且分配独立的新临时文件名
    assert.equal(await save(src, true), 'saved')
    assert.equal(writes, writesBefore + 1)
    assert.equal(createdTargets.length, 2)
    assert.notEqual(createdTargets[0], createdTargets[1])
    assert.ok(deletedTargets.includes(createdTargets[1]))

    // 2. 下载超时返回 timeout 且相册写入 0
    const timeoutSrc = { uri: 'https://picsum.photos/id/102/1440/1920.jpg' }
    const writesBeforeTimeout = writes
    remoteDownloadHook = (_uri, target) => {
      createdTargets.push(target)
      let rejectFn
      const p = new Promise((_res, rej) => {
        rejectFn = rej
      })
      return {
        downloadAsync: () => p,
        cancelAsync: async () => {
          rejectFn(Error('TIMED_OUT'))
        },
      }
    }
    assert.equal(await save(timeoutSrc, true, { timeoutMs: 25 }), 'timeout')
    assert.equal(writes, writesBeforeTimeout)
    assert.ok(deletedTargets.includes(createdTargets.at(-1)))

    // 3. 非图片 Content-Type 返回 unsupported 且相册写入 0
    const htmlSrc = { uri: 'https://picsum.photos/id/103/page.jpg' }
    remoteDownloadHook = (_uri, target) => {
      createdTargets.push(target)
      return {
        downloadAsync: async () => ({
          uri: target,
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
        cancelAsync: async () => {},
      }
    }
    assert.equal(await save(htmlSrc, true), 'unsupported')
    assert.equal(writes, writesBeforeTimeout)
    assert.ok(deletedTargets.includes(createdTargets.at(-1)))

    // 4. 超限体积（> 25 MB）与 0 字节文件返回 unsupported 且相册写入 0
    const hugeSrc = { uri: 'https://picsum.photos/id/104/huge.jpg' }
    remoteDownloadHook = (_uri, target) => {
      createdTargets.push(target)
      return {
        downloadAsync: async () => ({
          uri: target,
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        }),
        cancelAsync: async () => {},
      }
    }
    fsGetInfoHook = async () => ({ exists: true, size: MAX_SAVE_IMAGE_BYTES + 1 })
    assert.equal(await save(hugeSrc, true), 'unsupported')
    fsGetInfoHook = async () => ({ exists: true, size: 0 })
    assert.equal(await save(hugeSrc, true), 'unsupported')
    assert.equal(writes, writesBeforeTimeout)

    // 5. 一旦进入 Library.Asset.create 系统相册写入阶段再 cancelSave，等待系统回执不强行中断
    fsGetInfoHook = async () => ({ exists: true, size: 4096 })
    const commitSrc = { uri: 'https://picsum.photos/id/105/commit.jpg' }
    let releaseCommit
    mediaCreateHook = () =>
      new Promise((resolve) => {
        releaseCommit = resolve
      })
    const commitPromise = save(commitSrc, true)
    await tick()
    await tick()
    cancelSave(commitSrc) // 已进入系统相册写入，不得强行中断
    releaseCommit()
    assert.equal(await commitPromise, 'saved')
    assert.equal(writes, writesBeforeTimeout + 1)
  } finally {
    remoteDownloadHook = null
    fsGetInfoHook = null
    fsDeleteHook = null
    mediaCreateHook = null
  }
})

test('W3 · Content-Type 白名单与文件头魔数一致，拒绝伪装或未登记格式', async () => {
  permit = true
  const before = writes
  try {
    // image/jpg 是合法别名，按 jpeg 魔数校验并放行
    fsHeadHook = () => JPEG_HEAD
    remoteDownloadHook = (_uri, target) => ({
      downloadAsync: async () => ({
        uri: target,
        status: 200,
        headers: { 'Content-Type': 'image/jpg' },
      }),
      cancelAsync: async () => {},
    })
    assert.equal(await save({ uri: 'https://picsum.photos/id/201/800/600' }, true), 'saved')
    assert.equal(writes, before + 1)

    // 伪装为 image/jpeg 的 HTML 必须拒绝
    fsHeadHook = () => Buffer.from('<html><body>not image</body></html>').toString('base64')
    remoteDownloadHook = (_uri, target) => ({
      downloadAsync: async () => ({
        uri: target,
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      }),
      cancelAsync: async () => {},
    })
    assert.equal(await save({ uri: 'https://picsum.photos/id/202/800/600' }, true), 'unsupported')

    // 声明 PNG 但实际为 JPEG 魔数必须拒绝
    fsHeadHook = () => JPEG_HEAD
    remoteDownloadHook = (_uri, target) => ({
      downloadAsync: async () => ({
        uri: target,
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
      cancelAsync: async () => {},
    })
    assert.equal(await save({ uri: 'https://picsum.photos/id/203/800/600' }, true), 'unsupported')

    // 未纳入白名单的 image/avif 仍拒绝
    fsHeadHook = () => PNG_HEAD
    remoteDownloadHook = (_uri, target) => ({
      downloadAsync: async () => ({
        uri: target,
        status: 200,
        headers: { 'Content-Type': 'image/avif' },
      }),
      cancelAsync: async () => {},
    })
    assert.equal(await save({ uri: 'https://picsum.photos/id/204/800/600' }, true), 'unsupported')

    // PNG 声明与魔数一致时放行
    remoteDownloadHook = (_uri, target) => ({
      downloadAsync: async () => ({
        uri: target,
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
      cancelAsync: async () => {},
    })
    assert.equal(await save({ uri: 'https://picsum.photos/id/205/800/600' }, true), 'saved')
    assert.equal(writes, before + 2)
  } finally {
    remoteDownloadHook = fsHeadHook = null
  }
})

test('W3 · 权限 lane 超时后释放可继续保存；相册写入 lane 挂起时新请求快速超时且不并发写', async () => {
  permit = true
  const platform = { OS: 'ios', Version: 17 }
  const orig = { OS: adapters['react-native'].Platform.OS, Version: adapters['react-native'].Platform.Version }
  const realNow = Date.now
  Object.assign(adapters['react-native'].Platform, platform)
  const writesBefore = writes
  try {
    // 1. 等待系统授权挂起命中预算超时，权限 lane 被释放，随后同一资源可继续保存
    permissionHook = () => new Promise(() => {})
    const src = { uri: 'https://picsum.photos/id/301/800/600' }
    assert.equal(await save(src, true, { timeoutMs: 25 }), 'timeout')
    assert.equal(writes, writesBefore)
    permissionHook = null
    const grantsBefore = grants
    assert.equal(await save(src, true), 'saved')
    assert.equal(grants, grantsBefore + 1)
    assert.equal(writes, writesBefore + 1)

    // 2. 相册写入挂起：超过阈值后新请求快速 timeout，不并发进入 Asset.create
    Object.assign(adapters['react-native'].Platform, { OS: 'android', Version: 33 })
    let enteredResolve
    const entered = new Promise((resolve) => { enteredResolve = resolve })
    let release
    mediaCreateHook = () => {
      enteredResolve()
      return new Promise((resolve) => { release = resolve })
    }
    const stuck = save({ uri: 'https://picsum.photos/id/302/800/600' }, true)
    await tick()
    await entered
    const offset = COMMIT_LANE_STUCK_MS + 1
    Date.now = () => realNow() + offset
    const startedAt = realNow()
    assert.equal(
      await save({ uri: 'https://picsum.photos/id/303/800/600' }, true, { timeoutMs: 5000 }),
      'timeout',
    )
    assert.ok(realNow() - startedAt < 1000, '挂起后的新写入请求应快速失败而非耗尽预算')
    assert.equal(writes, writesBefore + 1)
    Date.now = realNow
    release()
    assert.equal(await stuck, 'saved')
    assert.equal(writes, writesBefore + 2)
    mediaCreateHook = null
    assert.equal(await save({ uri: 'https://picsum.photos/id/304/800/600' }, true), 'saved')
    assert.equal(writes, writesBefore + 3)
  } finally {
    Date.now = realNow
    permissionHook = null
    mediaCreateHook = null
    Object.assign(adapters['react-native'].Platform, orig)
  }
})

test('E14 · 准备期挂起命中总预算超时；A→B→C 仅 C 接管；冷启队列部分缺项保留剩余有效项', async (t) => {
  // 1. 准备期（setAudioModeAsync）挂起命中本地 8000ms 总预算并熔断，事后迟到 resolve 绝不起播
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const m1 = await import(`../src/platform/player.ts?e14_budget_${Date.now()}`)
  const release1 = m1.mountPlayer()
  let releaseHungMode
  setAudioModeHook = () =>
    new Promise((resolve) => {
      releaseHungMode = resolve
    })
  const enginesBefore = engines.length
  try {
    m1.play(['a'], 0)
    await tick()
    assert.equal(m1.useSession.getState().loading, true)
    t.mock.timers.tick(8000)
    await tick()
    assert.equal(m1.useSession.getState().failed, true)
    assert.equal(m1.useSession.getState().loading, false)
    assert.equal(m1.useSession.getState().errorKind, 'track')
    // 挂起准备期迟到完成时旧代次必须被丢弃，零新建引擎
    releaseHungMode?.()
    await tick()
    assert.equal(engines.length, enginesBefore)
  } finally {
    setAudioModeHook = null
    release1()
  }

  // 2. A→B→C 连续快速切歌（准备期逆序返回）仅 C 接管播放
  const m2 = await import(`../src/platform/player.ts?e14_abc_${Date.now()}`)
  const release2 = m2.mountPlayer()
  const resolvers = []
  setAudioModeHook = () =>
    new Promise((resolve) => {
      resolvers.push(resolve)
    })
  const startEngineLen = engines.length
  try {
    m2.play(['a', 'b', 'c'], 0) // A
    await tick()
    m2.step(1) // B
    await tick()
    m2.step(1) // C
    await tick()
    assert.equal(resolvers.length, 3)
    // 逆序释放：先 C 后 B 再 A
    resolvers[2]()
    await tick()
    resolvers[1]()
    resolvers[0]()
    await tick()
    const created = engines.slice(startEngineLen)
    assert.equal(created.length, 1)
    assert.equal(created[0].id, 'c')
    assert.equal(created[0].playing, true)
    assert.equal(m2.current(m2.useSession.getState())?.id, 'c')
  } finally {
    setAudioModeHook = null
    release2()
  }

  // 3. 冷启队列部分缺项：保留有效曲目并修正 index（暂停态恢复）；全部缺项才回落空队列
  snapshot = JSON.stringify({
    ids: ['gone_live_1', 'a', 'b'],
    index: 2,
    position: 42,
    mode: 0,
  })
  const partialKeep = await import(`../src/platform/player.ts?e14_partial1_${Date.now()}`)
  assert.deepEqual(partialKeep.useSession.getState().ids, ['a', 'b'])
  assert.equal(partialKeep.useSession.getState().order.index, 1) // 仍指向 'b'
  assert.equal(partialKeep.useSession.getState().position, 42)
  assert.equal(partialKeep.useSession.getState().playing, false)

  snapshot = JSON.stringify({
    ids: ['a', 'gone_live_2', 'b'],
    index: 1,
    position: 33,
    mode: 0,
  })
  const partialShift = await import(`../src/platform/player.ts?e14_partial2_${Date.now()}`)
  assert.deepEqual(partialShift.useSession.getState().ids, ['a', 'b'])
  assert.equal(partialShift.useSession.getState().order.index, 1) // 顺延至 'b'
  assert.equal(partialShift.useSession.getState().position, 0)
  assert.equal(partialShift.useSession.getState().playing, false)

  snapshot = JSON.stringify({
    ids: ['gone_live_1', 'gone_live_2'],
    index: 0,
    position: 10,
    mode: 0,
  })
  const allMissing = await import(`../src/platform/player.ts?e14_missing_${Date.now()}`)
  assert.deepEqual(allMissing.useSession.getState().ids, [])
})

test('E10 · 10/100/500/1000 首本地曲目索引、队列快照与删除失效', async t => {
  extraPrefs.clear()
  const localMod = await import('../src/data/localTracks.ts')
  const batch = Array.from({ length: 1000 }, (_, i) => ({
    id: `local_perf_${String(i).padStart(4, '0')}`,
    title: `曲目 ${i}`,
    artist: '批量导入',
    uri: `file:///sandbox/Documents/funonline-audio/local_perf_${i}.mp3`,
    pic: i % 15,
    seconds: 180,
    format: 'MP3',
    sizeBytes: 1024 * 1024,
    addedAt: 1000 + i,
    isLocal: true,
  }))
  assert.equal(localMod.addLocalTracks(batch), true)

  for (const size of [10, 100, 500, 1000]) {
    const list = batch.slice(0, size)
    const ids = list.map(track => track.id)
    const measure = fn => {
      const samples = []
      for (let i = 0; i < 11; i++) {
        const start = performance.now()
        const count = fn()
        samples.push(performance.now() - start)
        assert.equal(count, size)
      }
      return samples.sort((a, b) => a - b)[5].toFixed(3)
    }
    const scan = measure(() => ids.filter(id => list.find(track => track.id === id)).length)
    const indexed = measure(() => ids.filter(id => localMod.findTrack(id)?.id === id).length)
    const snapshot = measure(() => {
      const raw = JSON.stringify({ ids, index: 0, position: 10, mode: 0, dismissed: false })
      return JSON.parse(raw).ids.length
    })
    t.diagnostic(`E10 ${size} 首，中位数线性 ${scan} ms，索引 ${indexed} ms，快照编解码 ${snapshot} ms`)
  }

  // 删除后即时失效
  assert.equal(localMod.removeLocalTrackRecord('local_perf_0999')?.id, 'local_perf_0999')
  assert.equal(localMod.findTrack('local_perf_0999'), undefined)
})

test('E16 / E22 · 超大与 0 字节音频被拒并清理；非私有目录 URI 不越界删除；删除失败记 audioCleanup 并可补偿回收', async () => {
  extraPrefs.clear()
  resetFaults()
  const localMod = await import('../src/data/localTracks.ts')
  const importMod = await import('../src/platform/importAudio.ts')

  // 1. 私有目录归属校验（当前私有根 + 兼容历史沙盒绝对路径，拒绝外部与路径穿越）
  const docDir = 'file:///sandbox/Documents/'
  assert.equal(
    localMod.isOwnedLocalMediaUri('file:///sandbox/Documents/funonline-audio/local_1.mp3', 'audio', docDir),
    true,
  )
  assert.equal(
    localMod.isOwnedLocalMediaUri(
      'file:///var/mobile/Containers/Data/Application/OLD-UUID/Documents/funonline-audio/local_1.mp3',
      'audio',
      docDir,
    ),
    true,
  )
  assert.equal(
    localMod.isOwnedLocalMediaUri('file:///sdcard/Music/external.mp3', 'audio', docDir),
    false,
  )
  assert.equal(
    localMod.isOwnedLocalMediaUri('file:///sandbox/Documents/funonline-audio/../secret.txt', 'audio', docDir),
    false,
  )
  assert.equal(
    localMod.isOwnedLocalMediaUri('file:///sandbox/Documents/funonline-audio/%2e%2e/secret.txt', 'audio', docDir),
    false,
  )

  const deletedUris = []
  let copiedCount = 0
  let shouldDeleteFail = false
  fsCopyHook = async () => {
    copiedCount++
  }
  fsDeleteHook = async (uri) => {
    if (shouldDeleteFail) throw Error('EACCES')
    deletedUris.push(uri)
  }

  try {
    // 2. 导入前预检拒绝 > 150 MB 音频（不拷贝）
    const preOversized = await importMod.processIncomingAssets([
      {
        uri: 'file:///picker/huge.flac',
        name: 'huge.flac',
        size: importMod.MAX_AUDIO_IMPORT_BYTES + 1024,
      },
    ])
    assert.equal(preOversized.rejected, 1)
    assert.equal(preOversized.imported.length, 0)
    assert.equal(copiedCount, 0)

    // 3. 导入后实测拒绝 > 150 MB 与 0 字节文件，并立即删除拷贝目标
    fsGetInfoHook = async (uri) => {
      if (uri.endsWith('/')) return { exists: true }
      return { exists: true, size: importMod.MAX_AUDIO_IMPORT_BYTES + 1 }
    }
    const postOversized = await importMod.processIncomingAssets([
      { uri: 'file:///picker/unknown_huge.mp3', name: 'unknown_huge.mp3' },
    ])
    assert.equal(postOversized.rejected, 1)
    assert.equal(postOversized.imported.length, 0)
    assert.equal(deletedUris.length, 1)

    fsGetInfoHook = async (uri) => {
      if (uri.endsWith('/')) return { exists: true }
      return { exists: true, size: 0 }
    }
    const zeroByte = await importMod.processIncomingAssets([
      { uri: 'file:///picker/empty.mp3', name: 'empty.mp3' },
    ])
    assert.equal(zeroByte.rejected, 1)
    assert.equal(zeroByte.imported.length, 0)
    assert.equal(deletedUris.length, 2)

    // 4. 非私有目录 URI 在 deleteLocalAudioTrack 时绝不越界调用 deleteAsync
    localMod.addLocalTracks([
      {
        id: 'local_outside_0001',
        title: '外部路径样本',
        artist: '测试',
        uri: 'file:///sdcard/Music/do-not-delete.mp3',
        coverUri: 'file:///sdcard/Pictures/do-not-delete.jpg',
        pic: 0,
        seconds: 120,
        format: 'MP3',
        sizeBytes: 2048,
        addedAt: 1,
        isLocal: true,
      },
    ])
    const delCountBefore = deletedUris.length
    assert.equal(await importMod.deleteLocalAudioTrack('local_outside_0001'), true)
    assert.equal(deletedUris.length, delCountBefore)

    // 5. 私有目录文件删除失败记 audioCleanup（绝不误记 photoCleanup）且登记待补偿队列
    const ownedAudioUri = 'file:///sandbox/Documents/funonline-audio/local_owned_0002.mp3'
    const ownedCoverUri = 'file:///sandbox/Documents/funonline-audio-covers/local_owned_0002.jpg'
    localMod.addLocalTracks([
      {
        id: 'local_owned_0002',
        title: '私有路径样本',
        artist: '测试',
        uri: ownedAudioUri,
        coverUri: ownedCoverUri,
        pic: 0,
        seconds: 120,
        format: 'MP3',
        sizeBytes: 2048,
        addedAt: 2,
        isLocal: true,
      },
    ])
    shouldDeleteFail = true
    assert.equal(await importMod.deleteLocalAudioTrack('local_owned_0002'), true)
    assert.equal(faultCount('audioCleanup'), 2)
    assert.equal(faultCount('photoCleanup'), 0)
    assert.deepEqual(
      importMod.getPendingAudioCleanups().sort(),
      [ownedAudioUri, ownedCoverUri].sort(),
    )

    // 恢复权限后补偿清理成功并清空队列
    shouldDeleteFail = false
    assert.equal(await importMod.flushPendingAudioCleanups(), 2)
    assert.deepEqual(importMod.getPendingAudioCleanups(), [])
  } finally {
    fsCopyHook = null
    fsDeleteHook = null
    fsGetInfoHook = null
  }
})

test('E07 · 等待系统写入队列时取消，文件统计挂起时超时，均不得迟到写入', async () => {
  permit = true
  const before = writes
  let finish
  mediaCreateHook = () => new Promise(resolve => { finish = resolve })
  try {
    const first = save({ uri: 'https://picsum.photos/a.jpg' }, true)
    await tick()
    const second = { uri: 'https://picsum.photos/b.jpg' }
    const waiting = save(second, true)
    await tick()
    cancelSave(second)
    mediaCreateHook = null
    finish()
    assert.equal(await first, 'saved')
    assert.equal(await waiting, 'canceled')
    fsGetInfoHook = () => new Promise(() => {})
    assert.equal(await save(second, true, { timeoutMs: 15 }), 'timeout')
    assert.equal(writes, before + 1)
  } finally {
    fsGetInfoHook = mediaCreateHook = null
  }
})

test('E18 · 候选包拒绝旧许可且不申请权限，撤回中断下载和播放，保留其他队列项', async () => {
  const rights = await import('../src/data/sourceRights.ts')
  const src = { uri: 'https://picsum.photos/id/11/800/600' }
  const previous = { grants, writes }
  const id = 'live_audius_99'
  tracks.push({ id, title: '合成', streamUrl: 'https://example.invalid/99' })
  const player = await import('../src/platform/player.ts?rights')
  const unmount = player.mountPlayer()
  try {
    runtime.extra.variant = 'preview'
    assert.equal(await save(src, true), 'restricted')
    assert.equal(grants, previous.grants)
    runtime.extra.variant = 'development'
    remoteDownloadHook = () => ({
      downloadAsync: () => new Promise(() => {}),
      cancelAsync: async () => {},
    })
    const running = save(src, true)
    await tick()
    rights.setSourceDisabled('picsum', true)
    assert.equal(await running, 'restricted')
    assert.equal(writes, previous.writes)
    player.play([id, 'a'], 0)
    await tick()
    const engine = engines.at(-1)
    assert.equal(engine.playing, true)
    rights.setSourceDisabled('audius', true)
    assert.equal(engine.released, true)
    assert.equal(player.useSession.getState().playing, false)
    assert.deepEqual(player.useSession.getState().ids, ['a'])
  } finally {
    runtime.extra.variant = 'development'
    remoteDownloadHook = null
    rights.resetDisabledSources()
    tracks.pop()
    unmount()
  }
})

test('E16 · 统计缺失、复制中断和目录伪装均不保留记录或删除外部文件', async () => {
  const local = await import('../src/data/localTracks.ts')
  const audio = await import('../src/platform/importAudio.ts')
  const root = 'file:///sandbox/Documents/'
  const removed = []
  const count = local.getLocalTracks().length
  try {
    fsDeleteHook = async uri => { removed.push(uri) }
    fsGetInfoHook = async () => ({ exists: true })
    fsCopyHook = async ({ from }) => { if (from.endsWith('partial.mp3')) throw Error('IO') }
    const result = await audio.processIncomingAssets([
      { name: 'unknown.mp3', uri: 'file:///picker/unknown.mp3', size: 1024 },
      { name: 'partial.mp3', uri: 'file:///picker/partial.mp3' },
    ])
    assert.equal(result.rejected, 1)
    assert.equal(result.failed, 1)
    assert.equal(local.getLocalTracks().length, count)
    assert.equal(removed.length, 2)
    assert.ok(removed.every(uri => uri.startsWith(root + 'funonline-audio/')))
    for (const uri of [
      'file:///sdcard/Documents/funonline-audio/local_x.mp3',
      root + 'funonline-audio/local_x.mp3?file=a',
      root + 'funonline-audio/%252e%252e%252foutside.mp3',
    ]) assert.equal(local.isOwnedLocalMediaUri(uri, 'audio', root), false)
  } finally {
    fsCopyHook = fsDeleteHook = fsGetInfoHook = null
  }
})
