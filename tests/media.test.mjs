/** 媒体故障注入与播放快照回归。以替身隔离系统权限、音频和持久化。 */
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
const adapters = {
  'expo-file-system/legacy': {
    cacheDirectory:'file:///cache/',
    copyAsync: async ({from, to}) => {
      staged.push(to)
      if (from === 'broken') throw Error('full')
    },
    deleteAsync: async uri => {
      assert.equal(uri, staged.pop())
    },
  },
  'expo-audio': {
    setAudioModeAsync: async () => {},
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
      assert.equal(writeOnly, true)
      grants++
      return { granted: permit }
    },
    Asset: {
      async create(uri) {
        writes++
        if (embedded === 'rejected' || uri === 'file:///2.jpg') throw Error('storage')
      },
    },
  },
  'expo-asset': {
    Asset: {
      fromModule: (id) => ({
        downloadAsync: async () => ({ localUri: embedded ?? 'file:///' + id + '.jpg', type:'jpg' }),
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
  '@/data/catalog': { tracks },
  '@/data/localTracks': {
    allTracks: () => tracks,
    retainQueue: () => {},
    findTrack: (id) => tracks.find((t) => t.id === id),
    isLocalTrack: (t) => Boolean(t?.localUri),
    updateLocalTrackDuration: () => {},
  },
  '@/data/library': {
    value: key => key === 'session' ? snapshot : historySnapshot,
    persist: (key, v) => {
      if (key === 'session') snapshot = v
      else historySnapshot = v
    },
  },
}
globalThis.mediaMocks = adapters
registerHooks({
  resolve(name, context, next) {
    if (name === '@/platform/diagnostics')
      return { shortCircuit: true, url: new URL('../src/platform/diagnostics.ts', import.meta.url).href }
    if (name === '@/data/scenarios')
      return {
        shortCircuit: true,
        url: new URL('../src/data/scenarios.ts', import.meta.url).href,
      }
    if (['@/data/visits', '@/data/rss', '@/data/rules'].includes(name)) {
      return { shortCircuit: true, url: new URL('../src/' + name.slice(2) + '.ts', import.meta.url).href }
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
const { save } = await import('../src/platform/save.ts')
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
  const previous = {...platform}
  Object.assign(platform, {OS:'android',Version:34})
  try {
    const start = writes
    embedded = 'assets_mock_images_0'
    assert.equal(await save(31,true),'saved')
    assert.equal(writes,start+1)
    for (embedded of ['../unsafe', 'broken', 'rejected']) {
      assert.equal(await save(32,true),'saveError')
      assert.deepEqual(staged,[])
    }
    assert.equal(writes,start+2)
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
  m.prepare(['a','b','c'], 1)
  assert.equal(m.current(m.useSession.getState()).id, 'b')
  assert.equal(m.useSession.getState().playing, false)
  m.prepare(['a','c'], 0)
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
    // 未加载完成时上报原生错误，必须立即切换下一首而非等待 8 秒超时。
    first.emit({ isLoaded: false, playing: false, error: 'The operation could not be completed' })
    await tick()
    assert.equal(first.released, true)
    const second = engines.at(-1)
    assert.equal(second.id, 'b')
    assert.equal(m.current(m.useSession.getState()).id, 'b')

    // 正常播放后点击暂停应立刻同步 playing=false，避免 iOS pause() 无状态回调导致按钮卡死。
    second.emit({ isLoaded: true, playing: true, currentTime: 5, duration: 36 })
    assert.equal(m.useSession.getState().playing, true)
    m.toggle()
    assert.equal(second.playing, false)
    assert.equal(m.useSession.getState().playing, false)

    // 暂停期间若底层原生实例失效，再次点按播放必须自动重建引擎从断点续播。
    second.isLoaded = false
    second.currentStatus = { playbackState: 'failed', error: 'reset' }
    m.toggle()
    await tick()
    const recovered = engines.at(-1)
    assert.notEqual(recovered, second)
    assert.equal(recovered.id, 'b')
    assert.equal(recovered.position, 5)
    assert.equal(recovered.playing, true)

    // 队列末尾曲目也报原生错误时，立刻进入 failed 态并停止转圈。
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
    // iOS 应解析为本地 file:// 缓存地址并保持音频会话活跃
    Object.assign(platform, { OS: 'ios' })
    embedded = 'file:///cache/ExponentAsset-track.m4a'
    m.play(['a'], 0)
    await tick()
    const iosEngine = engines.at(-1)
    assert.deepEqual(iosEngine.id, { uri: 'file:///cache/ExponentAsset-track.m4a' })
    assert.equal(iosEngine.options?.keepAudioSessionActive, true)

    // Android 预览/正式包返回 file:///android_res/ 时回落原始资源 ID 且不强占会话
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
    m.prepare(['a','b'], 0)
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
