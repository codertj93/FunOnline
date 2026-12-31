/** P1/P2、M2 · 以轻量原生桩执行清理交互，并核对矮屏与队列的手势约束。 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import { runInNewContext } from 'node:vm'
import { w } from '../src/ui/words.ts'

const read = (file) => readFileSync(new URL('../src/features/' + file, import.meta.url), 'utf8')

/** 保留实际组件的确认、回执和重渲染路径，仅替换原生视图与磁盘接口。 */
function storageScreen() {
  let confirmed = false
  let result = true
  let calls = 0
  let cursor = 0
  const state = []
  const messages = []
  const jsx = (_, props) => props
  const modules = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: {
      useEffect() {},
      useState(initial) {
        const key = cursor++
        state[key] ??= initial
        return [state[key], (value) => { state[key] = value }]
      },
    },
    'expo-image': { Image: { async clearDiskCache() {
      calls++
      if (result instanceof Error) throw result
      return result
    } } },
    '@/ui': { radii: {}, useTheme: () => ({ colors: {}, styles: {} }) },
    '@/ui/words': { w },
    '@/ui/Overlay': { dialog: { confirm: async () => confirmed }, toast: { show: (msg) => messages.push(msg) } },
    '@/data/library': { useLibrary: () => ({ favorites: [], history: [], read: [] }) },
    '@/data/localTracks': { useLocalTracks: () => [] },
    '@/data/notes': { useLocalNotes: () => [] },
    '@/data/videoSources': { useVideoCatalog: (sel) => sel({ favorites: [] }) },
    '@/features/video/copy': {
      videoCopy: {
        savedVideosCount: '收藏短片',
        videoCacheTitle: '视频播放缓存',
        videoCacheInfo: '仅清理视频缓存',
        videoCacheClear: '清理视频缓存',
        videoCacheCleared: '已清理视频缓存',
      },
    },
    '@/platform/videoEngine': {
      clearVideoDiskCache: async () => true,
      readVideoCacheBytes: async () => 0,
    },
    '@/platform/diagnostics': { diagnostics: () => '' },
    'react-native': {},
    './shared': {},
  }
  const exports = {}
  const { outputText } = ts.transpileModule(read('library/Storage.tsx'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  runInNewContext(outputText, { exports, require: (name) => modules[name] })
  function render() {
    cursor = 0
    const card = exports.Storage().children[2].children
    return { badge: card[0].children[1].text, button: card[2] }
  }
  return {
    render, messages, count: () => calls,
    async clear(allow, response) {
      confirmed = allow
      result = response
      render().button.onPress()
      await new Promise((resolve) => setImmediate(resolve))
    },
  }
}

test('PV06/E09 · 取消不清盘，失败或异常后不沿用上次成功徽章', async () => {
  const screen = storageScreen()
  await screen.clear(false, true)
  assert.equal(screen.count(), 0)
  assert.equal(screen.messages.length, 0)
  for (const failure of [false, new Error('disk')]) {
    await screen.clear(true, true)
    assert.equal(screen.render().badge, w.cacheScopeCleaned)
    assert.equal(screen.messages.at(-1).tone, 'success')
    await screen.clear(true, failure)
    assert.equal(screen.render().badge, w.cacheScopeManaged)
    assert.equal(screen.messages.at(-1).tone, 'error')
    assert.equal(screen.render().button.disabled, false)
  }
  assert.equal(screen.count(), 4)
})

test('PV02 · 矮屏将收藏与故障重试放进各自可滚动的列表头', () => {
  assert.match(read('library/index.tsx'), /<FeedList[\s\S]*compactHeader && collectionHeader[\s\S]*<\/FeedList>/)
})

test('PV09 · 队列只接受单指纵向拖动，系统中断不得触发退栈', () => {
  const source = read('music/Queue.tsx')
  assert.match(source, /\.maxPointers\(1\)[\s\S]*\.failOffsetX/)
  assert.match(source, /\.onEnd\(\(e, success\)[\s\S]*if \(!success \|\| closingSV.get\(\)\) return/)
})

test('E13 · 收藏来源会话绑定完整序列，返回后旧令牌失效', () => {
  const exports = {}
  let focus
  let route
  let selected
  const modules = {
    react: {
      useCallback: (fn) => fn,
      useLayoutEffect: (fn) => fn(),
      useRef: (current) => ({ current }),
    },
    'expo-router': {
      router: { push: (next) => { route = next } },
      useFocusEffect: (fn) => { focus = fn },
    },
  }
  const { outputText } = ts.transpileModule(read('photoOrigin.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  runInNewContext(outputText, { exports, require: (name) => modules[name] })
  const origin = exports.usePhotoOrigin((id) => { selected = id })
  const blur = focus()
  const ids = Array.from({ length: 100 }, (_, i) => 'photo_' + i)
  origin.open(ids[49], [...ids, ...ids])
  blur()
  const { token } = route.params
  assert.equal(route.params.ids, undefined)
  assert.deepEqual([...exports.photoOriginList(token)], ids)
  assert.equal(exports.photoOriginList([token]), undefined)
  exports.notePhotoPage(token, ids[50])
  focus()
  assert.equal(selected, ids[50])
  assert.equal(exports.photoOriginList(token), undefined)
})
