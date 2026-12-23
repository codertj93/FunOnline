import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const tracks = ['a', 'b', 'c'].map((id) => ({ id, title: id, file: id }))
const engines = []
let rejectSource
let onState
let snapshot,
  grants = 0,
  permit = false,
  writes = 0
const adapters = {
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
        if (uri === 'file:///2.jpg') throw Error('storage')
      },
    },
  },
  'expo-asset': {
    Asset: {
      fromModule: (id) => ({
        downloadAsync: async () => ({ localUri: 'file:///' + id + '.jpg' }),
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

test('T07 · every unavailable source is tried once, even in repeat-one', async () => {
  const attempts = []
  rejectSource = (id) => {
    attempts.push(id)
    throw Error('unavailable')
  }
  const m = await import('../src/platform/player.ts?failure')
  const release = m.mountPlayer()
  try {
    m.chooseMode(1)
    m.play(['a', 'b', 'c'], 1)
    await tick()
    assert.deepEqual(attempts, ['b', 'c', 'a'])
    assert.equal(m.useSession.getState().failed, true)
    assert.equal(m.useSession.getState().loading, false)
  } finally {
    release()
    rejectSource = undefined
  }
})
