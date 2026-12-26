/** 主题切换、本地音乐解析、个人随笔持久化、Android 更新检查与打包精简插件回归测试。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const packagingPlugin = require('../plugins/withAndroidPackaging.js')

const prefStore = new Map()
const adapters = {
  'react-native': {
    Platform: { OS: 'android', select: (obj) => obj.android ?? obj.default },
    StyleSheet: { create: (x) => x, hairlineWidth: 0.5 },
    Linking: { openURL: async () => {} },
    useColorScheme: () => 'light',
  },
  'expo-constants': {
    default: {
      expoConfig: {
        version: '0.1.0',
        extra: {
          androidBuild: 3,
          androidDownloadUrl: 'https://www.pgyer.com/suishenhuabao',
        },
      },
    },
  },
  '@/data/catalog': {
    tracks: [{ id: 't1', title: '内置示例', artist: '画报', pic: 0, seconds: 60, file: 1 }],
  },
  '@/data/library': {
    value: (key) => prefStore.get(key),
    persist: (key, val) => {
      prefStore.set(key, val)
    },
  },
  zustand: {
    create: (init) => {
      let state = init()
      const useStore = (selector) => (selector ? selector(state) : state)
      useStore.getState = () => state
      useStore.setState = (next) => {
        state = { ...state, ...(typeof next === 'function' ? next(state) : next) }
      }
      return useStore
    },
  },
}

globalThis.enhanceMocks = adapters
registerHooks({
  resolve(name, context, next) {
    if (name === '@/platform/diagnostics') {
      return {
        shortCircuit: true,
        url: new URL('../src/platform/diagnostics.ts', import.meta.url).href,
      }
    }
    if (Object.hasOwn(adapters, name)) {
      const mod = adapters[name]
      const exports = Object.keys(mod)
        .filter((k) => k !== 'default')
        .map((k) => `export const ${k} = globalThis.enhanceMocks[${JSON.stringify(name)}][${JSON.stringify(k)}];`)
        .join('\n')
      const def = Object.hasOwn(mod, 'default')
        ? `export default globalThis.enhanceMocks[${JSON.stringify(name)}].default;`
        : ''
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(exports + '\n' + def),
      }
    }
    return next(name, context)
  },
})

const theme = await import('../src/ui/theme.ts')
const localTracks = await import('../src/data/localTracks.ts')
const notes = await import('../src/data/notes.ts')
const updateCheck = await import('../src/platform/updateCheck.ts')

test('主题模式：非法值回退 system，三态解析准确跟随浅色/夜间/系统', () => {
  assert.equal(theme.parseThemeMode('"dark"'), 'dark')
  assert.equal(theme.parseThemeMode('"light"'), 'light')
  assert.equal(theme.parseThemeMode('"system"'), 'system')
  assert.equal(theme.parseThemeMode('dark'), 'system')
  assert.equal(theme.parseThemeMode('"invalid"'), 'system')
  assert.equal(theme.parseThemeMode(undefined), 'system')

  assert.equal(theme.resolveColorScheme('light', 'dark'), 'light')
  assert.equal(theme.resolveColorScheme('dark', 'light'), 'dark')
  assert.equal(theme.resolveColorScheme('system', 'dark'), 'dark')
  assert.equal(theme.resolveColorScheme('system', 'light'), 'light')
  assert.equal(theme.resolveColorScheme('system', null), 'light')
})

test('本地音乐：正确解析歌手-歌名、编码路径、序号前缀与格式白名单', () => {
  assert.deepEqual(localTracks.parseAudioFilename('01. 周杰伦 - 晴天.flac'), {
    title: '晴天',
    artist: '周杰伦',
    format: 'FLAC',
    ext: 'flac',
  })
  assert.deepEqual(localTracks.parseAudioFilename('02 - %E5%A4%9C%E6%9B%B2.mp3'), {
    title: '夜曲',
    artist: '本地导入',
    format: 'MP3',
    ext: 'mp3',
  })
  assert.equal(localTracks.isSupportedAudioFile('demo.m4a'), true)
  assert.equal(localTracks.isSupportedAudioFile('voice.unknown', 'audio/mpeg'), true)
  assert.equal(localTracks.isSupportedAudioFile('photo.jpg', 'image/jpeg'), false)
  assert.equal(localTracks.formatFileSize(512 * 1024), '512 KB')
  assert.equal(localTracks.formatFileSize(3.5 * 1024 * 1024), '3.5 MB')
  assert.ok(localTracks.pickCoverIndex('seed-a', 15) >= 0 && localTracks.pickCoverIndex('seed-a', 15) < 15)

  const added = localTracks.addLocalTracks([
    {
      id: 'local_test_001',
      title: '测试本地曲',
      artist: '测试歌手',
      uri: 'file:///docs/a.mp3',
      pic: 2,
      seconds: 0,
      format: 'MP3',
      sizeBytes: 2048,
      addedAt: 1000,
      isLocal: true,
    },
  ])
  assert.equal(added, true)
  assert.equal(localTracks.findTrack('local_test_001')?.title, '测试本地曲')
  assert.equal(localTracks.updateLocalTrackMeta('local_test_001', { title: '重命名曲目', artist: '新歌手' }), true)
  localTracks.updateLocalTrackDuration('local_test_001', 184.6)
  assert.equal(localTracks.findTrack('local_test_001')?.seconds, 185)
  assert.equal(localTracks.removeLocalTrackRecord('local_test_001')?.id, 'local_test_001')
  assert.equal(localTracks.findTrack('local_test_001'), undefined)
})

test('个人随笔：边界校验、新建/编辑/删除与本地草稿自动防丢恢复', () => {
  assert.deepEqual(notes.validateNote({ title: '  ', body: '正文' }), { ok: false, reason: 'emptyTitle' })
  assert.deepEqual(notes.validateNote({ title: '标题', body: '' }), { ok: false, reason: 'emptyBody' })
  assert.deepEqual(notes.validateNote({ title: 'a'.repeat(61), body: '正文' }), { ok: false, reason: 'titleTooLong' })
  assert.deepEqual(notes.validateNote({ title: '标题', body: 'a'.repeat(5001) }), { ok: false, reason: 'bodyTooLong' })
  assert.deepEqual(notes.validateNote({ title: '雨后散步', body: '微风拂面。' }), { ok: true })

  notes.saveNoteDraft({ title: '未发草稿', body: '半段文字', channel: '日记', pic: 3 })
  assert.equal(notes.readNoteDraft()?.title, '未发草稿')

  const created = notes.saveLocalNote({
    title: '雨后散步',
    body: '微风拂面，听见远处电车声。',
    channel: '随笔',
    pic: 4,
  })
  assert.ok(created?.id.startsWith('note_'))
  assert.equal(notes.readNoteDraft(), null)
  assert.equal(notes.findLocalNote(created.id)?.title, '雨后散步')

  const updated = notes.saveLocalNote({
    id: created.id,
    title: '雨后散步（修订）',
    body: '补充了一段黄昏光影。',
    channel: '摄影',
    pic: 5,
  })
  assert.equal(updated?.id, created.id)
  assert.equal(notes.findLocalNote(created.id)?.channel, '摄影')

  assert.equal(notes.deleteLocalNote(created.id), true)
  assert.equal(notes.findLocalNote(created.id), undefined)
})

test('Android 应用内检查更新：主机白名单、版本/构建比较与蒲公英页面解析', () => {
  assert.equal(updateCheck.isAllowedUpdateUrl('https://www.pgyer.com/suishenhuabao'), true)
  assert.equal(updateCheck.isAllowedUpdateUrl('http://www.pgyer.com/suishenhuabao'), false)
  assert.equal(updateCheck.isAllowedUpdateUrl('https://evil.example.com/suishenhuabao'), false)

  assert.ok(updateCheck.compareReleases({ version: '0.1.0', build: 2 }, { version: '0.1.0', build: 3 }) > 0)
  assert.ok(updateCheck.compareReleases({ version: '0.1.0', build: 3 }, { version: '0.2.0', build: 1 }) > 0)
  assert.equal(updateCheck.compareReleases({ version: '0.1.0', build: 3 }, { version: '0.1.0', build: 3 }), 0)
  assert.ok(updateCheck.compareReleases({ version: '0.2.0', build: 1 }, { version: '0.1.9', build: 9 }) < 0)

  const sampleHtml = `
    <li>版本：0.1.0 (build 4)</li>
    <li>大小：31.4 MB</li>
    <div class="update-description">修复若干交互问题<br/>支持夜间模式</div>
  `
  const parsed = updateCheck.parsePgyerRelease(sampleHtml, 'https://www.pgyer.com/suishenhuabao')
  assert.deepEqual(parsed, {
    version: '0.1.0',
    build: 4,
    sizeText: '31.4 MB',
    description: '修复若干交互问题 支持夜间模式',
    downloadUrl: 'https://www.pgyer.com/suishenhuabao',
  })
  assert.equal(updateCheck.parsePgyerRelease('<html>no version here</html>', 'https://www.pgyer.com/suishenhuabao'), null)
})

test('Android 打包精简插件：幂等覆写原生库压缩与资源裁剪属性', () => {
  const initial = [
    { type: 'property', key: 'expo.useLegacyPackaging', value: 'false' },
    { type: 'property', key: 'other.prop', value: '1' },
  ]
  const once = packagingPlugin.applyProperties(initial)
  const twice = packagingPlugin.applyProperties(once)
  assert.deepEqual(twice, once)
  const map = Object.fromEntries(once.map((item) => [item.key, item.value]))
  assert.equal(map['other.prop'], '1')
  assert.equal(map['expo.useLegacyPackaging'], 'true')
  assert.equal(map['android.enableShrinkResourcesInReleaseBuilds'], 'true')
  assert.equal(map['expo.gif.enabled'], 'false')
  assert.equal(map['expo.webp.enabled'], 'false')
})
