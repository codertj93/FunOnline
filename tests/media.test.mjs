import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const tracks = ['a', 'b', 'c'].map((id) => ({ id, title: id, file: id }))
const engines = []
let audioLoads = 0
let rejectSource
let onState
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
    createAudioPlayer(id) {
      rejectSource?.(id)
      const p = {
        id,
        isLoaded: true,
        position: 0,
        playing: false,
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
  '@/data/library': {
    value: () => snapshot,
    persist: (_, v) => {
      snapshot = v
    },
  },
  zustand: {
    create: (init) => {
      let s = init()
      return {
        getState: () => s,
        setState: (x) => {
          s = { ...s, ...x }
        },
      }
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
    if (name === '@/data/rules')
      return {
        shortCircuit: true,
        url: new URL('../src/data/rules.ts', import.meta.url).href,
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
