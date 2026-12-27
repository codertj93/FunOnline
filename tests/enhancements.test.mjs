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
    art: [10, 11, 12, 13, 14, 15],
    tracks: [{ id: 't1', title: '内置示例', artist: '画报', pic: 0, seconds: 60, file: 1 }],
  },
  '@/data/library': {
    persistNotes: (data, clearDraft) => {
      const snapshot = new Map(prefStore)
      try {
        adapters['@/data/library'].persist('localNotes', data)
        if (clearDraft) adapters['@/data/library'].persist('noteDraft', 'null')
      } catch (error) {
        prefStore.clear()
        snapshot.forEach((value, key) => prefStore.set(key, value))
        throw error
      }
    },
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
    if (['@/data/visits', '@/data/rss', '@/data/rules'].includes(name)) {
      return { shortCircuit: true, url: new URL('../src/' + name.slice(2) + '.ts', import.meta.url).href }
    }
    if (name === '@/platform/diagnostics') {
      return {
        shortCircuit: true,
        url: new URL('../src/platform/diagnostics.ts', import.meta.url).href,
      }
    }
    if (name === '@/data/http') {
      return {
        shortCircuit: true,
        url: new URL('../src/data/http.ts', import.meta.url).href,
      }
    }
    if (name === '@/data/storage') {
      return {
        shortCircuit: true,
        url: new URL('../src/data/storage.ts', import.meta.url).href,
      }
    }
    if (name === './library' && context.parentURL?.endsWith('/storage.ts')) {
      name = '@/data/library'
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
const storage = await import('../src/data/storage.ts')
const localTracks = await import('../src/data/localTracks.ts')
const notes = await import('../src/data/notes.ts')
const updateCheck = await import('../src/platform/updateCheck.ts')
const audioMeta = await import('../src/platform/audioMetadata.ts')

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

test('音频元数据解析：MP3 ID3v2.3/v2.4 内嵌封面（JPEG/PNG）与中文标题歌手提取', () => {
  const utf8 = (s) => Buffer.from(s, 'utf8')
  const fakeJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
  const u32be = (n) => Uint8Array.from([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff])
  const syncsafe = (n) =>
    Uint8Array.from([(n >>> 21) & 0x7f, (n >>> 14) & 0x7f, (n >>> 7) & 0x7f, n & 0x7f])

  const makeFrame = (id, payload) => Buffer.concat([Buffer.from(id, 'ascii'), u32be(payload.length), Buffer.from([0, 0]), Buffer.from(payload)])
  const tit2 = makeFrame('TIT2', Buffer.concat([Buffer.from([3]), utf8('夜曲')]))
  const tpe1 = makeFrame('TPE1', Buffer.concat([Buffer.from([3]), utf8('周杰伦')]))
  const apic = makeFrame(
    'APIC',
    Buffer.concat([
      Buffer.from([3]), // UTF-8
      Buffer.from('image/jpeg\0', 'ascii'),
      Buffer.from([3]), // Front Cover
      Buffer.from('cover\0', 'utf8'),
      Buffer.from(fakeJpeg),
    ]),
  )
  const body = Buffer.concat([tit2, tpe1, apic])
  const mp3 = new Uint8Array(Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0]), syncsafe(body.length), body]))

  const parsed = audioMeta.parseAudioMetadataFromBytes(mp3)
  assert.equal(parsed.title, '夜曲')
  assert.equal(parsed.artist, '周杰伦')
  assert.equal(parsed.coverExt, 'jpg')
  assert.deepEqual(parsed.coverBytes, fakeJpeg)
})

test('音频元数据解析：M4A covr/©nam/©ART 与 FLAC PICTURE/VORBIS_COMMENT 提取', () => {
  const fakePng = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
  const u32be = (n) => Buffer.from([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff])
  const box = (name, content) => Buffer.concat([u32be(8 + content.length), Buffer.from(name, 'latin1'), content])
  const dataAtom = (payload) => box('data', Buffer.concat([Buffer.alloc(8), Buffer.from(payload)]))

  const ilst = box(
    'ilst',
    Buffer.concat([
      box('\u00a9nam', dataAtom(Buffer.from('海风', 'utf8'))),
      box('\u00a9ART', dataAtom(Buffer.from('画报原声', 'utf8'))),
      box('covr', dataAtom(fakePng)),
    ]),
  )
  const meta = box('meta', Buffer.concat([Buffer.alloc(4), ilst]))
  const moov = box('moov', box('udta', meta))
  const ftyp = box('ftyp', Buffer.from('M4A \0\0\0\0', 'ascii'))
  const m4a = new Uint8Array(Buffer.concat([ftyp, moov]))

  const m4aRes = audioMeta.parseAudioMetadataFromBytes(m4a)
  assert.equal(m4aRes.title, '海风')
  assert.equal(m4aRes.artist, '画报原声')
  assert.equal(m4aRes.coverExt, 'png')
  assert.deepEqual(m4aRes.coverBytes, fakePng)

  // FLAC: VORBIS_COMMENT + PICTURE
  const u32le = (n) => Buffer.from([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff])
  const u24be = (n) => Buffer.from([(n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff])
  const vcTitle = Buffer.from('TITLE=晴空', 'utf8')
  const vcArtist = Buffer.from('ARTIST=旅人', 'utf8')
  const vcPayload = Buffer.concat([u32le(0), u32le(2), u32le(vcTitle.length), vcTitle, u32le(vcArtist.length), vcArtist])
  const vcBlock = Buffer.concat([Buffer.from([4]), u24be(vcPayload.length), vcPayload])

  const mime = Buffer.from('image/png', 'ascii')
  const picPayload = Buffer.concat([
    u32be(3),
    u32be(mime.length),
    mime,
    u32be(0),
    Buffer.alloc(16),
    u32be(fakePng.length),
    Buffer.from(fakePng),
  ])
  const picBlock = Buffer.concat([Buffer.from([0x80 | 6]), u24be(picPayload.length), picPayload])
  const flac = new Uint8Array(Buffer.concat([Buffer.from('fLaC', 'ascii'), vcBlock, picBlock]))

  const flacRes = audioMeta.parseAudioMetadataFromBytes(flac)
  assert.equal(flacRes.title, '晴空')
  assert.equal(flacRes.artist, '旅人')
  assert.equal(flacRes.coverExt, 'png')
  assert.deepEqual(flacRes.coverBytes, fakePng)
})

test('封面资源回落：本地曲目内嵌封面与随笔本机图片封面优先展示，缺失回落内置画报', () => {
  assert.deepEqual(
    localTracks.trackCoverSource({
      id: 'local_cov_1',
      title: '测试',
      artist: '歌手',
      uri: 'file:///a.mp3',
      pic: 1,
      coverUri: 'file:///covers/local_cov_1.jpg',
      seconds: 60,
      format: 'MP3',
      sizeBytes: 1000,
      addedAt: 1,
      isLocal: true,
    }),
    { uri: 'file:///covers/local_cov_1.jpg' },
  )
  assert.equal(
    localTracks.trackCoverSource({
      id: 'local_cov_2',
      title: '无封面',
      artist: '歌手',
      uri: 'file:///b.mp3',
      pic: 2,
      seconds: 60,
      format: 'MP3',
      sizeBytes: 1000,
      addedAt: 1,
      isLocal: true,
    }),
    12,
  )

  notes.saveNoteDraft({
    title: '带图草稿',
    body: '内容',
    channel: '摄影',
    pic: 1,
    coverUri: 'file:///docs/funonline-note-covers/c1.jpg',
  })
  assert.equal(notes.readNoteDraft()?.coverUri, 'file:///docs/funonline-note-covers/c1.jpg')
  const saved = notes.saveLocalNote({
    title: '带图随笔',
    body: '本机相册封面测试',
    channel: '摄影',
    pic: 1,
    coverUri: 'file:///docs/funonline-note-covers/c1.jpg',
  })
  assert.deepEqual(notes.noteCoverSource(saved), { uri: 'file:///docs/funonline-note-covers/c1.jpg' })
  assert.equal(notes.noteCoverSource({ pic: 3 }), 13)
  notes.deleteLocalNote(saved.id)
})

test('偏好存储工具：readJsonPref / writeJsonPref 正确读写、缺省回退与坏 JSON 容错', () => {
  const fallback = { mood: 'all', count: 0 }
  const parseObj = (raw) => {
    if (!raw) return fallback
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && 'mood' in parsed) return parsed
      return fallback
    } catch {
      return fallback
    }
  }
  assert.deepEqual(storage.readJsonPref('test_missing_key', parseObj), fallback)

  assert.equal(storage.writeJsonPref('test_pref_key', { mood: 'city', count: 5 }), true)
  assert.deepEqual(storage.readJsonPref('test_pref_key', parseObj), { mood: 'city', count: 5 })

  prefStore.set('test_broken_json', '{not-valid-json')
  assert.deepEqual(storage.readJsonPref('test_broken_json', parseObj), fallback)
})

test('M2 · 换批后从足迹找回曲目，清空足迹不影响当前队列，退出队列后释放', async () => {
  const history = await import('../src/data/visits.ts')
  const track = {
    id: 'live_audius_sample', audiusId: 'sample', title: '示例', artist: '作者',
    isRemote: true, sourceName: 'Audius', license: '署名', seconds: 80, pic: 1,
    streamUrl: 'https://example.invalid/temporary',
  }
  localTracks.setRemoteTracks([track])
  assert.equal(history.recordListen(track), true)
  localTracks.setRemoteTracks([])
  assert.equal(localTracks.findTrack(track.id)?.title, track.title)
  assert.doesNotMatch(prefStore.get('recentHistory'), /temporary|streamUrl/)
  localTracks.retainQueue([track.id])
  assert.equal(history.clearRecentHistory(), true)
  assert.equal(localTracks.findTrack(track.id)?.id, track.id)
  localTracks.retainQueue([])
  assert.equal(localTracks.findTrack(track.id), undefined)
})
