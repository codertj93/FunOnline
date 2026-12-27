/**
 * 随笔数据安全、草稿持久化、封面引用守卫与故障域隔离回归测试（E01 / E02 / PV03 / E16 / E22）
 *
 * 覆盖核心不变量：
 * 1. E01：更新已有随笔 B 绝不误清独立新稿草稿 A；写失败时两者原状保持不变；
 * 2. E02 / PV03：逐键注入 noteDraft / localNotes 写失败与清稿失败，确认返回 false 且不丢稿；
 * 3. E02 / E16：封面先提交新引用后回收，isCoverUriReferenced 守卫拒绝删除仍被引用的文件，
 *    isOwnedNoteCoverUri 严格拦截越界与路径穿越，超大封面（> 20 MB）拒绝落盘；
 * 4. E22：随笔/草稿读写与解析异常严格计入 notesWrite，绝不误计入 audioSnapshot；
 * 5. 重启一致性：模拟冷启重新解析持久化键值，验证数据与草稿逐字段一致。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const prefStore = new Map()
const failWriteKeys = new Set()
const mockFiles = new Map()
const deletedLog = []
let pickerResponse = { canceled: true, assets: [] }
const toastEvents = []

const DOC_DIR = 'file:///sandbox/Documents/'

const adapters = {
  '@/data/catalog': {
    art: [10, 11, 12, 13, 14, 15, 16, 17],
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
      if (failWriteKeys.has(key)) {
        throw new Error(`INJECTED_PERSIST_FAIL:${key}`)
      }
      prefStore.set(key, val)
    },
  },
  '@/data/visits': {
    forgetRecent: () => {},
  },
  '@/ui/Overlay': {
    toast: {
      show: (opts) => toastEvents.push(opts),
    },
  },
  '@/ui/words': {
    w: {
      writeError: '本机写入失败，请重试',
    },
  },
  'expo-file-system/legacy': {
    documentDirectory: DOC_DIR,
    getInfoAsync: async (uri) => {
      if (mockFiles.has(uri)) {
        return { exists: true, size: mockFiles.get(uri).size }
      }
      if (uri === `${DOC_DIR}funonline-note-covers/`) {
        return { exists: true, isDirectory: true }
      }
      return { exists: false }
    },
    makeDirectoryAsync: async () => {},
    copyAsync: async ({ from, to }) => {
      const src = mockFiles.get(from) ?? { size: 1024 }
      mockFiles.set(to, { ...src })
    },
    deleteAsync: async (uri) => {
      deletedLog.push(uri)
      mockFiles.delete(uri)
    },
  },
  'expo-image-picker': {
    launchImageLibraryAsync: async () => pickerResponse,
    requestCameraPermissionsAsync: async () => ({ granted: true }),
    launchCameraAsync: async () => pickerResponse,
  },
  zustand: {
    create: (init) => {
      let state
      const setState = (next) => {
        state = { ...state, ...(typeof next === 'function' ? next(state) : next) }
      }
      const getState = () => state
      state = init(setState, getState)
      const useStore = (selector) => (selector ? selector(state) : state)
      useStore.getState = getState
      useStore.setState = setState
      return useStore
    },
  },
}

globalThis.notesRegMocks = adapters

registerHooks({
  resolve(name, context, next) {
    if (name === './model' && context.parentURL?.endsWith('/preferences.ts')) {
      return {
        shortCircuit: true,
        url: new URL('../src/features/news/model.ts', import.meta.url).href,
      }
    }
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
        .map(
          (k) =>
            `export const ${k} = globalThis.notesRegMocks[${JSON.stringify(name)}][${JSON.stringify(k)}];`,
        )
        .join('\n')
      return {
        shortCircuit: true,
        url: 'data:text/javascript,' + encodeURIComponent(exports),
      }
    }
    return next(name, context)
  },
})

const diagnostics = await import('../src/platform/diagnostics.ts')
const notes = await import('../src/data/notes.ts')
const pickCover = await import('../src/platform/pickCoverImage.ts')
const readerPrefs = await import('../src/features/news/preferences.ts')

function resetEnv() {
  failWriteKeys.clear()
  prefStore.clear()
  mockFiles.clear()
  deletedLog.length = 0
  toastEvents.length = 0
  diagnostics.resetFaults()
  // 清理内存中的随笔
  for (const n of [...notes.getLocalNotes()]) {
    notes.deleteLocalNote(n.id)
  }
  prefStore.clear()
  diagnostics.resetFaults()
}

test('E01 · 更新已有随笔 B 不得清除独立新稿草稿 A；写失败时两者均保持不变', () => {
  resetEnv()

  // 1. 先保存已有随笔 B
  const coverB = `${DOC_DIR}funonline-note-covers/cover_b.jpg`
  const noteB = notes.saveLocalNote({
    title: '随笔 B 原标题',
    body: '随笔 B 原正文内容',
    channel: '随笔',
    pic: 2,
    coverUri: coverB,
  })
  assert.ok(noteB)

  // 2. 撰写新稿 A 并保留草稿离开（无 id 的独立新稿草稿）
  const coverA = `${DOC_DIR}funonline-note-covers/cover_a.jpg`
  assert.equal(
    notes.saveNoteDraft({
      title: '独立新稿 A',
      body: '正在写的一段游记草稿',
      channel: '日记',
      pic: 4,
      coverUri: coverA,
    }),
    true,
  )
  assert.equal(notes.readNoteDraft()?.title, '独立新稿 A')
  assert.equal(notes.readNoteDraft()?.coverUri, coverA)

  // 3. 注入 localNotes 写失败，尝试编辑 B → B 原文与 A 草稿都保持不变，计入 notesWrite
  failWriteKeys.add('localNotes')
  const failedUpdate = notes.saveLocalNote({
    id: noteB.id,
    title: '随笔 B 失败修改',
    body: '不应覆盖旧内容',
    channel: '摄影',
    pic: 5,
  })
  assert.equal(failedUpdate, null)
  assert.equal(notes.findLocalNote(noteB.id)?.title, '随笔 B 原标题')
  assert.equal(notes.readNoteDraft()?.title, '独立新稿 A')
  assert.equal(diagnostics.faultCount('notesWrite'), 1)
  assert.equal(diagnostics.faultCount('audioSnapshot'), 0)
  failWriteKeys.delete('localNotes')

  // 4. 正常编辑并保存随笔 B → B 更新生效，独立新稿草稿 A 完整保留！
  const updatedB = notes.saveLocalNote({
    id: noteB.id,
    title: '随笔 B 修订标题',
    body: '随笔 B 修订后的正文',
    channel: '摄影',
    pic: 6,
    coverUri: coverB,
  })
  assert.equal(updatedB?.id, noteB.id)
  assert.equal(notes.findLocalNote(noteB.id)?.title, '随笔 B 修订标题')
  const draftAfterEditB = notes.readNoteDraft()
  assert.ok(draftAfterEditB, '更新已有随笔 B 后独立新稿草稿 A 不得被清除')
  assert.equal(draftAfterEditB.title, '独立新稿 A')
  assert.equal(draftAfterEditB.body, '正在写的一段游记草稿')
  assert.equal(draftAfterEditB.coverUri, coverA)

  // 5. 模拟冷启重解析：确认持久化层 B 已更新且 A 草稿完好
  const coldNotes = notes.parseLocalNotes(prefStore.get('localNotes'))
  const coldDraft = notes.parseNoteDraft(prefStore.get('noteDraft'))
  assert.equal(coldNotes.length, 1)
  assert.equal(coldNotes[0].title, '随笔 B 修订标题')
  assert.equal(coldDraft?.title, '独立新稿 A')
  assert.equal(coldDraft?.coverUri, coverA)

  // 6. 新建随笔 C 落盘后，独立新稿草稿（无 id）才被清除
  const noteC = notes.saveLocalNote({
    title: '独立新稿 A 完稿',
    body: '完成后的正文',
    channel: '日记',
    pic: 4,
    coverUri: coverA,
  })
  assert.ok(noteC)
  assert.equal(notes.readNoteDraft(), null)
})

test('E01 · 若草稿显式绑定目标随笔 ID，则仅在更新该随笔时清理对应草稿', () => {
  resetEnv()
  const noteB = notes.saveLocalNote({
    title: '旧文 B',
    body: '旧文正文',
    channel: '随笔',
    pic: 1,
  })
  assert.ok(noteB)

  // 写入绑定到 noteB.id 的草稿
  assert.equal(
    notes.saveNoteDraft({
      id: noteB.id,
      title: '旧文 B 草稿',
      body: '改到一半',
      channel: '随笔',
      pic: 1,
    }),
    true,
  )
  assert.equal(notes.readNoteDraft()?.id, noteB.id)

  // 保存 noteB 时该对应草稿被清理
  const updated = notes.saveLocalNote({
    id: noteB.id,
    title: '旧文 B 终稿',
    body: '改完了',
    channel: '随笔',
    pic: 1,
  })
  assert.ok(updated)
  assert.equal(notes.readNoteDraft(), null)
})

test('E02 & PV03 & E22 · 逐键注入写失败、清稿失败、快速提交与故障码隔离', () => {
  resetEnv()

  // 1. noteDraft 写入失败：返回 false，不静默吞错，严格计入 notesWrite 而非 audioSnapshot
  failWriteKeys.add('noteDraft')
  assert.equal(
    notes.saveNoteDraft({
      title: '断电前草稿',
      body: '尚未落盘',
      channel: '随笔',
      pic: 7,
    }),
    false,
  )
  assert.equal(notes.readNoteDraft(), null)
  assert.equal(diagnostics.faultCount('notesWrite'), 1)
  assert.equal(diagnostics.faultCount('audioSnapshot'), 0)
  failWriteKeys.delete('noteDraft')

  // 2. 正常写入草稿后，注入 noteDraft 清除失败（PV03 放弃草稿失败场景）
  const draftCover = `${DOC_DIR}funonline-note-covers/draft_1.jpg`
  assert.equal(
    notes.saveNoteDraft({
      title: '待确认草稿',
      body: '内容仍在',
      channel: '摘录',
      pic: 3,
      coverUri: draftCover,
    }),
    true,
  )
  failWriteKeys.add('noteDraft')
  assert.equal(notes.clearNoteDraft(), false)
  // 清除失败时原草稿仍持久化存在，封面仍被引用保护
  assert.equal(notes.readNoteDraft()?.title, '待确认草稿')
  assert.equal(notes.isCoverUriReferenced(draftCover), true)
  assert.equal(diagnostics.faultCount('notesWrite'), 2)
  assert.equal(diagnostics.faultCount('audioSnapshot'), 0)
  failWriteKeys.delete('noteDraft')

  // 3. 350ms 防抖前用户直接点保存：即使未触发防抖，saveLocalNote 仍完整落盘并清理旧新稿草稿
  const fastSaved = notes.saveLocalNote({
    title: '快速提交随笔',
    body: '在防抖窗口内直接保存',
    channel: '随笔',
    pic: 7,
  })
  assert.ok(fastSaved)
  assert.equal(notes.findLocalNote(fastSaved.id)?.title, '快速提交随笔')
  assert.equal(notes.readNoteDraft(), null)

  // 4. 损坏 JSON 解析计入 notesWrite，audioSnapshot 仍为 0
  assert.deepEqual(notes.parseLocalNotes('{broken-json'), [])
  assert.equal(notes.parseNoteDraft('{broken-draft'), null)
  assert.equal(diagnostics.faultCount('notesWrite'), 4)
  assert.equal(diagnostics.faultCount('audioSnapshot'), 0)
})

test('E02 & E16 · 封面引用保护（isCoverUriReferenced）、私有目录归属与 20MB 体积上限', async () => {
  resetEnv()

  const cover1 = `${DOC_DIR}funonline-note-covers/c1.jpg`
  const cover2 = `${DOC_DIR}funonline-note-covers/c2.jpg`
  const legacyCover = 'file:///old-sandbox/Documents/funonline-note-covers/legacy_1.png'
  mockFiles.set(cover1, { size: 2048 })
  mockFiles.set(cover2, { size: 4096 })
  mockFiles.set(legacyCover, { size: 1024 })

  // 1. 先提交 cover1 到草稿，再模拟换图 cover2 时草稿写失败 → cover1 仍被引用，严禁删除！
  assert.equal(
    notes.saveNoteDraft({
      title: '带封面草稿',
      body: '内容',
      channel: '摄影',
      pic: 1,
      coverUri: cover1,
    }),
    true,
  )
  failWriteKeys.add('noteDraft')
  assert.equal(
    notes.saveNoteDraft({
      title: '带封面草稿',
      body: '内容',
      channel: '摄影',
      pic: 1,
      coverUri: cover2,
    }),
    false,
  )
  failWriteKeys.delete('noteDraft')

  // cover1 仍被持久化草稿引用，回收函数必须拒绝删除
  assert.equal(notes.isCoverUriReferenced(cover1), true)
  const deletedWhileRef = await pickCover.deleteNoteCoverFile(cover1, {
    keepIfReferenced: notes.isCoverUriReferenced,
  })
  assert.equal(deletedWhileRef, false)
  assert.equal(mockFiles.has(cover1), true)

  // 2. 草稿成功提交 cover2 引用后，cover1 解除引用可安全回收，而 cover2 受到保护
  assert.equal(
    notes.saveNoteDraft({
      title: '带封面草稿',
      body: '内容',
      channel: '摄影',
      pic: 1,
      coverUri: cover2,
    }),
    true,
  )
  assert.equal(notes.isCoverUriReferenced(cover1), false)
  assert.equal(notes.isCoverUriReferenced(cover2), true)
  assert.equal(
    await pickCover.deleteNoteCoverFile(cover1, {
      keepIfReferenced: notes.isCoverUriReferenced,
    }),
    true,
  )
  assert.equal(mockFiles.has(cover1), false)
  assert.equal(
    await pickCover.deleteNoteCoverFile(cover2, {
      keepIfReferenced: notes.isCoverUriReferenced,
    }),
    false,
  )
  assert.equal(mockFiles.has(cover2), true)

  // 3. 路径归属与防穿越守卫（E16）
  assert.equal(pickCover.isOwnedNoteCoverUri(cover2, DOC_DIR), true)
  assert.equal(pickCover.isOwnedNoteCoverUri(legacyCover, DOC_DIR), true)
  for (const unsafe of [
    undefined,
    '',
    'https://example.com/funonline-note-covers/a.jpg',
    `${DOC_DIR}other-dir/a.jpg`,
    `${DOC_DIR}funonline-note-covers/`,
    `${DOC_DIR}funonline-note-covers/sub/a.jpg`,
    `${DOC_DIR}funonline-note-covers/../secret.db`,
    `${DOC_DIR}funonline-note-covers/%2e%2e/secret.db`,
    `${DOC_DIR}funonline-note-covers/a.jpg?x=1`,
    'file:///etc/passwd',
  ]) {
    assert.equal(
      pickCover.isOwnedNoteCoverUri(unsafe, DOC_DIR),
      false,
      `应拒绝越界或非法封面路径: ${String(unsafe)}`,
    )
    assert.equal(await pickCover.deleteNoteCoverFile(unsafe), false)
  }

  // 4. 超过 20 MB 上限的图片返回 tooLarge，且不产生残留文件
  const hugeSrc = 'file:///tmp/huge.jpg'
  mockFiles.set(hugeSrc, { size: pickCover.MAX_COVER_BYTES + 1 })
  pickerResponse = {
    canceled: false,
    assets: [{ uri: hugeSrc, mimeType: 'image/jpeg', fileSize: pickCover.MAX_COVER_BYTES + 1 }],
  }
  const tooLargeRes = await pickCover.pickCoverFromGallery()
  assert.deepEqual(tooLargeRes, { status: 'tooLarge' })

  // 5. 合法大小图片可正常落盘到私有目录
  const normalSrc = 'file:///tmp/normal.png'
  mockFiles.set(normalSrc, { size: 512 * 1024 })
  pickerResponse = {
    canceled: false,
    assets: [{ uri: normalSrc, mimeType: 'image/png', fileSize: 512 * 1024 }],
  }
  const pickedRes = await pickCover.pickCoverFromGallery()
  assert.equal(pickedRes.status, 'picked')
  if (pickedRes.status === 'picked') {
    assert.equal(pickCover.isOwnedNoteCoverUri(pickedRes.uri, DOC_DIR), true)
    assert.equal(pickedRes.uri.endsWith('.png'), true)
  }
})

test('E22 / PV01 · 阅读偏好写入失败记 prefsWrite 并弹错误提示，持久化为 version: 2', () => {
  resetEnv()

  // 正常写入 version: 2
  readerPrefs.useReaderSettings.getState().setTheme('white')
  assert.deepEqual(JSON.parse(prefStore.get('readerPrefs')), {
    version: 2,
    theme: 'white',
    size: 18,
  })

  // 注入 readerPrefs 写失败 → 记录 prefsWrite 并弹窗提示
  failWriteKeys.add('readerPrefs')
  readerPrefs.useReaderSettings.getState().setTheme('warm')
  assert.equal(diagnostics.faultCount('prefsWrite'), 1)
  assert.equal(diagnostics.faultCount('audioSnapshot'), 0)
  assert.ok(toastEvents.some((t) => t.tone === 'error'))
  failWriteKeys.delete('readerPrefs')
})

test('E01/E02 · 提交正文时清稿失败须原子回滚，失效的旧文 ID 不得新建或清稿', () => {
  resetEnv()
  const draft = { title: '清稿失败', body: '草稿仍在', channel: '随笔', pic: 2 }
  assert.equal(notes.saveNoteDraft(draft), true)
  const previous = prefStore.get('localNotes')
  failWriteKeys.add('noteDraft')
  assert.equal(notes.saveLocalNote(draft), null)
  assert.equal(prefStore.get('localNotes'), previous)
  failWriteKeys.clear()
  assert.equal(notes.saveLocalNote({ ...draft, id: 'note_missing_1234' }), null)
  assert.equal(notes.readNoteDraft()?.body, draft.body)
})
