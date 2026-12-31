/**
 * 个人随笔与日记创作/编辑页（/news/compose）
 *
 * 功能与安全约束（E01 / E02 / PV03 / PV14 / E22）：
 * 1. 支持新建与编辑已有随笔（通过路由参数 id 区分），提供标题、分类标签、本机相册/拍照/内置画报配图与多行正文编辑；
 * 2. 双端键盘避让闭环：实时订阅系统键盘高度收缩滚动视口（兼容 iOS 与 Android Edge-to-Edge），
 *    通过 bodyLengthRef 避免每输入一个字重订系统键盘事件（E22）；
 * 3. 草稿状态显式四态（idle / saving / saved / error）：350ms 防抖真正提交成功前仅提示「正在缓存草稿…」，
 *    写入失败明确提示错误，绝不假报已缓存；离开新建页时同步写入草稿并校验结果，写入失败留在当前页（E02）；
 * 4. 顶栏「放弃草稿」强制弹出破坏性二次确认，取消时逐字段与封面不变；确认后仅在 clearNoteDraft 成功时清空状态并回收未引用临时封面（PV03）；
 * 5. 封面先提交新引用再回收旧临时文件，并通过 isCoverUriReferenced 守卫杜绝误删已提交附件（E02 / E16）；
 * 6. 横向内置封面选择器挂载时自动滚入默认选中项，保存按钮通过 savingRef 防止连点重复提交（PV14）。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router'
import { art } from '@/data/catalog'
import {
  clearNoteDraft,
  findLocalNote,
  isCoverUriReferenced,
  NOTE_CATEGORIES,
  readNoteDraft,
  saveLocalNote,
  saveNoteDraft,
  validateNote,
  type NoteCategory,
  type LocalNote,
} from '@/data/notes'
import {
  deleteNoteCoverFile,
  pickCoverFromCamera,
  pickCoverFromGallery,
  type PickCoverResult,
} from '@/platform/pickCoverImage'
import {
  Badge,
  Button,
  Card,
  ChoicePills,
  Head,
  pageGutter,
  Picture,
  radii,
  TextField,
  useTheme,
} from '@/ui'
import { Camera, Check, Landscape, Trash } from '@/ui/icons'
import { SpringPressable } from '@/ui/Motion'
import { dialog, toast } from '@/ui/Overlay'
import { usePane } from '@/ui/Window'
import { w } from '@/ui/words'
import { back, Gone } from '../library/shared'
import { copy } from './copy'

const coverChoices = [0, 1, 2, 3, 4, 6, 7, 11, 13, 14]
const COVER_ITEM_STRIDE = 82 // 72 缩略图宽度 + 10 间距
const categoryOptions = NOTE_CATEGORIES.map((c) => ({ value: c, label: c }))

type DraftStatus = 'idle' | 'saving' | 'saved' | 'error'

/** 无效编辑深链不得打开独立新稿，避免将错误目标当作可覆盖的草稿。 */
export default function NoteEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>()
  const existing = typeof id === 'string' ? findLocalNote(id) : undefined
  if (id !== undefined && !existing) return <Gone />
  return <NoteForm key={existing?.id ?? 'new'} existing={existing} />
}

/** 使用稿件标识隔离编辑态，防止原生返回与防抖写入互相覆盖。 */
function NoteForm({ existing }: { existing?: LocalNote }) {
  const editing = Boolean(existing)
  const { colors, styles } = useTheme()
  const { usable: width, frame } = usePane(true)
  const insets = useSafeAreaInsets()

  const [initial] = useState(() => {
    const draft = editing ? null : readNoteDraft()
    return {
      title: existing?.title ?? draft?.title ?? '',
      body: existing?.body ?? draft?.body ?? '',
      channel: existing?.channel ?? draft?.channel ?? ('随笔' as NoteCategory),
      pic: existing?.pic ?? draft?.pic ?? 7,
      coverUri: existing?.coverUri ?? draft?.coverUri,
      restored: Boolean(!editing && draft),
    }
  })
  const [title, setTitle] = useState(initial.title)
  const [body, setBody] = useState(initial.body)
  const [channel, setChannel] = useState<NoteCategory>(initial.channel)
  const [pic, setPic] = useState<number>(initial.pic)
  const [coverUri, setCoverUri] = useState<string | undefined>(initial.coverUri)
  const [pickingCover, setPickingCover] = useState(false)
  const [restoredDraft, setRestoredDraft] = useState(initial.restored)
  const [draftStatus, setDraftStatus] = useState<DraftStatus>(
    initial.restored ? 'saved' : 'idle',
  )
  const [allowLeave, setAllowLeave] = useState(false)
  const [keyboardHeight, setKeyboardHeight] = useState(0)

  const savedFlag = useRef(false)
  const savingRef = useRef(false)
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )
  const scrollRef = useRef<ScrollViewInstance>(null)
  const coverScrollRef = useRef<ScrollViewInstance>(null)
  const coverScrolledRef = useRef(false)
  const bodyInputRef = useRef<TextInputInstance>(null)
  const bodyFocusedRef = useRef(false)
  const bodyBlockYRef = useRef(0)
  const bodySelectionEndRef = useRef(initial.body.length)
  // E22：仅在输入回调更新正文长度 ref，避免键盘事件监听随每次按键反复销毁重绑
  const bodyLengthRef = useRef(initial.body.length)

  const scrollBodyIntoView = useCallback((toEnd = false) => {
    requestAnimationFrame(() => {
      if (toEnd) {
        scrollRef.current?.scrollToEnd({ animated: true })
      } else {
        scrollRef.current?.scrollTo({
          y: Math.max(0, bodyBlockYRef.current - 12),
          animated: true,
        })
      }
    })
  }, [])

  // 双端实时监听键盘高度：iOS 用 Will 事件零延迟跟随，Android 用 Did 事件精确适配 Edge-to-Edge
  useEffect(() => {
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const h = Math.max(0, (e.endCoordinates?.height ?? 0) - insets.bottom)
      setKeyboardHeight(h)
      if (bodyFocusedRef.current) {
        setTimeout(() => scrollBodyIntoView(bodyLengthRef.current > 80), 60)
      }
    })
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0)
    })
    return () => {
      showSub.remove()
      hideSub.remove()
    }
  }, [insets.bottom, scrollBodyIntoView])

  const cancelDraftTimer = useCallback(() => {
    if (draftTimerRef.current !== undefined) {
      clearTimeout(draftTimerRef.current)
      draftTimerRef.current = undefined
    }
  }, [])

  // 组件卸载时释放未触发的草稿防抖定时器
  useEffect(() => cancelDraftTimer, [cancelDraftTimer])

  /**
   * 调度 350ms 防抖草稿写入（E02）：
   * 真正落盘成功前处于 saving 态，写失败切换 error 态，绝不提前假报「已自动缓存」。
   */
  const scheduleDraftSave = useCallback(
    (next: {
      title: string
      body: string
      channel: NoteCategory
      pic: number
      coverUri?: string
    }) => {
      if (editing || savedFlag.current) return
      cancelDraftTimer()
      const hasContent = Boolean(
        next.title.trim() || next.body.trim() || next.coverUri,
      )
      if (!hasContent) {
        const ok = clearNoteDraft()
        setDraftStatus(ok ? 'idle' : 'error')
        return
      }
      setDraftStatus('saving')
      draftTimerRef.current = setTimeout(() => {
        draftTimerRef.current = undefined
        if (savedFlag.current) return
        const ok = saveNoteDraft(next)
        setDraftStatus(ok ? 'saved' : 'error')
      }, 350)
    },
    [editing, cancelDraftTimer],
  )

  function handleTitleChange(nextTitle: string) {
    setTitle(nextTitle)
    scheduleDraftSave({ title: nextTitle, body, channel, pic, coverUri })
  }

  function handleBodyChange(nextBody: string) {
    bodyLengthRef.current = nextBody.length
    setBody(nextBody)
    scheduleDraftSave({ title, body: nextBody, channel, pic, coverUri })
  }

  function handleChannelChange(nextChannel: NoteCategory) {
    setChannel(nextChannel)
    scheduleDraftSave({ title, body, channel: nextChannel, pic, coverUri })
  }

  const dirty = editing
    ? title.trim() !== existing?.title ||
      body.trim() !== existing?.body ||
      channel !== existing?.channel ||
      pic !== existing?.pic ||
      coverUri !== existing?.coverUri
    : Boolean(title.trim() || body.trim() || coverUri || draftStatus === 'error')

  usePreventRemove(dirty && !allowLeave, ({ repeat }) => {
    // 导航动作可能早于 React 提交 allowLeave，已成功发布时直接放行。
    if (savedFlag.current) {
      repeat()
      return
    }
    Keyboard.dismiss()
    void dialog
      .confirm({
        title: copy.discardNoteTitle,
        message: editing ? w.discardMessage : copy.discardNoteMessage,
        confirmLabel: editing ? w.drop : copy.keepDraftLeave,
        cancelLabel: w.stay,
        destructive: editing,
      })
      .then((confirmed) => {
        if (!confirmed) return
        if (!editing) {
          // E02：保留草稿离开前必须同步落盘并校验返回值，写失败则留在编辑页防丢稿
          cancelDraftTimer()
          const ok = saveNoteDraft({ title, body, channel, pic, coverUri })
          if (!ok) {
            setDraftStatus('error')
            toast.show({
              title: copy.draftLeaveSaveFail,
              tone: 'error',
              duration: 3200,
            })
            return
          }
          setDraftStatus('saved')
        } else if (coverUri && coverUri !== existing?.coverUri) {
          // 编辑旧文放弃未保存修改时，仅回收未被引用的新选临时封面
          void deleteNoteCoverFile(coverUri, {
            keepIfReferenced: isCoverUriReferenced,
          })
        }
        setAllowLeave(true)
        repeat()
      })
  })

  /** 更换或清除封面时在新建模式下先同步提交新引用，再由外层按引用守卫回收旧临时封面（E02）。 */
  function commitCoverChange(nextCoverUri: string | undefined, nextPic = pic) {
    if (editing || savedFlag.current) return
    cancelDraftTimer()
    const hasContent = Boolean(title.trim() || body.trim() || nextCoverUri)
    const ok = hasContent
      ? saveNoteDraft({
          title,
          body,
          channel,
          pic: nextPic,
          coverUri: nextCoverUri,
        })
      : clearNoteDraft()
    setDraftStatus(ok ? (hasContent ? 'saved' : 'idle') : 'error')
  }

  async function handlePickCover(picker: () => Promise<PickCoverResult>) {
    if (pickingCover) return
    Keyboard.dismiss()
    setPickingCover(true)
    try {
      const res = await picker()
      if (res.status === 'picked') {
        const prev = coverUri
        // 先提交新封面引用，再按 isCoverUriReferenced 守卫回收旧临时文件，避免写失败导致已提交封面被删
        commitCoverChange(res.uri)
        setCoverUri(res.uri)
        if (prev && prev !== existing?.coverUri && prev !== res.uri) {
          void deleteNoteCoverFile(prev, {
            keepIfReferenced: isCoverUriReferenced,
          })
        }
      } else if (res.status === 'denied') {
        const goSettings = await dialog.confirm({
          title: copy.cameraDenied,
          confirmLabel: w.settings,
          cancelLabel: w.cancel,
        })
        if (goSettings) void Linking.openSettings()
      } else if (res.status === 'unavailable') {
        toast.show({ title: copy.cameraUnavailable, tone: 'info' })
      } else if (res.status === 'tooLarge') {
        toast.show({ title: copy.coverTooLarge, tone: 'error' })
      } else if (res.status === 'error') {
        toast.show({ title: copy.coverPickError, tone: 'error' })
      }
    } finally {
      setPickingCover(false)
    }
  }

  function clearCustomCover(nextPic = pic) {
    const prev = coverUri
    commitCoverChange(undefined, nextPic)
    setCoverUri(undefined)
    if (prev && prev !== existing?.coverUri) {
      void deleteNoteCoverFile(prev, {
        keepIfReferenced: isCoverUriReferenced,
      })
    }
  }

  /** PV03：放弃草稿必须经破坏性确认；清稿写失败时留在当前态，不清空字段也不删除封面。 */
  async function confirmDropDraft() {
    Keyboard.dismiss()
    const confirmed = await dialog.confirm({
      title: copy.dropDraftTitle,
      message: copy.dropDraftMessage,
      confirmLabel: copy.dropDraftConfirm,
      cancelLabel: w.cancel,
      destructive: true,
    })
    if (!confirmed) return
    cancelDraftTimer()
    const ok = clearNoteDraft()
    if (!ok) {
      setDraftStatus('error')
      toast.show({ title: copy.dropDraftFail, tone: 'error', duration: 2800 })
      return
    }
    const prev = coverUri
    bodyLengthRef.current = 0
    setTitle('')
    setBody('')
    setChannel('随笔')
    setPic(7)
    setCoverUri(undefined)
    setRestoredDraft(false)
    setDraftStatus('idle')
    if (prev && prev !== existing?.coverUri) {
      void deleteNoteCoverFile(prev, {
        keepIfReferenced: isCoverUriReferenced,
      })
    }
    toast.show({ title: copy.dropDraftCleared, tone: 'info', duration: 1800 })
  }

  function handleSave() {
    if (savingRef.current) return
    Keyboard.dismiss()
    const check = validateNote({ title, body })
    if (!check.ok) {
      toast.show({ title: copy.noteSaveFail, tone: 'error' })
      return
    }
    savingRef.current = true
    let persisted = false
    try {
      cancelDraftTimer()
      const previousSavedCover = existing?.coverUri
      const result = saveLocalNote({
        id: existing?.id,
        title,
        body,
        channel,
        pic,
        coverUri,
      })
      if (!result) {
        if (!editing) setDraftStatus('error')
        toast.show({ title: copy.noteSaveFail, tone: 'error' })
        return
      }
      persisted = true
      savedFlag.current = true
      setAllowLeave(true)
      if (previousSavedCover && previousSavedCover !== coverUri) {
        void deleteNoteCoverFile(previousSavedCover, {
          keepIfReferenced: isCoverUriReferenced,
        })
      }
      toast.show({
        title: editing ? copy.noteUpdated : copy.noteSaved,
        tone: 'success',
        duration: 2000,
      })
      if (editing) {
        back()
      } else {
        router.replace({
          pathname: '/news/article/[id]',
          params: { id: result.id, segment: '3' },
        })
      }
    } catch {
      if (!editing) setDraftStatus('error')
      toast.show({ title: copy.noteSaveFail, tone: 'error' })
    } finally {
      // 仅在未完成持久化时释放保存锁；成功后保持锁定直到页面卸载，防止连点重复提交。
      if (!persisted) savingRef.current = false
    }
  }

  const valid = validateNote({ title, body }).ok
  const bodyCount = Array.from(body).length
  const keyboardVisible = keyboardHeight > 0
  const gutter = pageGutter(width)
  const hasDraftContent = dirty && !editing
  const draftHintText =
    draftStatus === 'saving'
      ? copy.draftSavingHint
      : draftStatus === 'saved'
        ? copy.draftSavedHint
        : draftStatus === 'error'
          ? copy.draftSaveErrorHint
          : null

  return (
    <SafeAreaView
      edges={['top', 'left', 'right', 'bottom']}
      style={[frame, { flex: 1, backgroundColor: colors.paper }]}
    >
      <View
        style={{
          alignSelf: 'center',
          width: '100%',
          maxWidth: 780,
          paddingHorizontal: gutter,
          paddingVertical: 4,
        }}
      >
        <Head title={editing ? copy.editNote : copy.writeNote} back={back}>
          <View style={[styles.row, { gap: 4 }]}>
            {!editing && hasDraftContent ? (
              <Button
                plain
                danger
                icon={Trash}
                label={copy.draftClear}
                onPress={() => void confirmDropDraft()}
              />
            ) : null}
            <Button
              plain
              label={copy.saveShort}
              disabled={!valid}
              onPress={handleSave}
            />
          </View>
        </Head>
      </View>

      {/* 通过真实的底部占位收缩可滚容器，确保键盘弹出时正文输入框与光标完整留在可视区域内 */}
      <View style={{ flex: 1, paddingBottom: keyboardHeight }}>
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: gutter,
            paddingTop: 10,
            paddingBottom: keyboardVisible ? 28 : 44,
            maxWidth: 780,
            width: '100%',
            alignSelf: 'center',
            gap: 18,
          }}
        >
          {restoredDraft ? (
            <Card
              style={{
                padding: 12,
                backgroundColor: colors.soft,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <Text style={[styles.caption, { color: colors.ink, flex: 1 }]}>
                {copy.draftRestored}
              </Text>
              <Badge text={copy.myNote} />
            </Card>
          ) : null}

          <TextField
            label={copy.noteTitleLabel}
            value={title}
            onChangeText={handleTitleChange}
            placeholder={copy.noteTitleHint}
            maxLength={60}
            returnKeyType="next"
            onSubmitEditing={() => bodyInputRef.current?.focus()}
          />

          <View style={{ gap: 8 }}>
            <Text style={styles.note}>{copy.noteCategoryLabel}</Text>
            <ChoicePills
              options={categoryOptions}
              value={channel}
              onChange={handleChannelChange}
              stretch
            />
          </View>

          <View style={{ gap: 10 }}>
            <Text style={styles.note}>{copy.noteCoverLabel}</Text>
            <View style={[styles.row, { gap: 10 }]}>
              <View style={{ flex: 1 }}>
                <Button
                  soft
                  icon={Landscape}
                  loading={pickingCover}
                  label={copy.pickFromGallery}
                  onPress={() => void handlePickCover(pickCoverFromGallery)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  soft
                  icon={Camera}
                  disabled={pickingCover}
                  label={copy.takePhoto}
                  onPress={() => void handlePickCover(pickCoverFromCamera)}
                />
              </View>
            </View>

            {coverUri ? (
              <Card style={{ padding: 10, gap: 10 }}>
                <Picture src={{ uri: coverUri }} ratio={1.6} radius={radii.media} />
                <View style={styles.spread}>
                  <Badge text={copy.customCoverBadge} />
                  <Button
                    plain
                    label={copy.clearCustomCover}
                    onPress={() => clearCustomCover()}
                  />
                </View>
              </Card>
            ) : null}

            <ScrollView
              ref={coverScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10, paddingVertical: 2 }}
              onLayout={() => {
                // PV14：初次挂载时自动滚入默认选中的内置画报封面（如 pic=7）
                if (coverScrolledRef.current || coverUri) return
                coverScrolledRef.current = true
                const idx = coverChoices.indexOf(initial.pic)
                if (idx > 0) {
                  requestAnimationFrame(() => {
                    coverScrollRef.current?.scrollTo({
                      x: Math.max(0, idx * COVER_ITEM_STRIDE - 40),
                      animated: false,
                    })
                  })
                }
              }}
            >
              {coverChoices.map((idx) => {
                const active = !coverUri && pic === idx
                return (
                  <SpringPressable
                    key={idx}
                    label={`${copy.noteCoverLabel} ${idx + 1}`}
                    selected={active}
                    scaleTo={0.94}
                    onPress={() => {
                      setPic(idx)
                      if (coverUri) {
                        clearCustomCover(idx)
                      } else {
                        scheduleDraftSave({
                          title,
                          body,
                          channel,
                          pic: idx,
                          coverUri: undefined,
                        })
                      }
                    }}
                    style={{
                      width: 72,
                      borderRadius: radii.chip,
                      borderCurve: 'continuous',
                      padding: 2,
                      borderWidth: 2,
                      borderColor: active ? colors.green : 'transparent',
                    }}
                  >
                    <Picture src={art[idx]} ratio={1} radius={radii.thumb} />
                    {active ? (
                      <View
                        style={{
                          position: 'absolute',
                          right: 6,
                          bottom: 6,
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          backgroundColor: colors.green,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Check size={13} color={colors.onPrimary} />
                      </View>
                    ) : null}
                  </SpringPressable>
                )
              })}
            </ScrollView>
          </View>

          <View
            onLayout={(e) => {
              bodyBlockYRef.current = e.nativeEvent.layout.y
            }}
          >
            <TextField
              inputRef={bodyInputRef}
              label={copy.noteBodyLabel}
              value={body}
              onChangeText={handleBodyChange}
              placeholder={copy.noteBodyHint}
              multiline
              minHeight={220}
              maxLength={5000}
              scrollEnabled={false}
              onFocus={() => {
                bodyFocusedRef.current = true
                scrollBodyIntoView(
                  body.length > 80 &&
                    bodySelectionEndRef.current >= body.length - 40,
                )
              }}
              onBlur={() => {
                bodyFocusedRef.current = false
              }}
              onSelectionChange={(e) => {
                bodySelectionEndRef.current = e.nativeEvent.selection.end
              }}
              onContentSizeChange={() => {
                // 仅在光标位于文末附近输入换行时自动滚至底部，回改前段文字时绝不拉走视线
                if (
                  bodyFocusedRef.current &&
                  keyboardHeight > 0 &&
                  bodySelectionEndRef.current >= body.length - 40
                ) {
                  scrollBodyIntoView(true)
                }
              }}
            />
          </View>

          {!editing && hasDraftContent && draftHintText ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[
                styles.caption,
                {
                  textAlign: 'center',
                  color:
                    draftStatus === 'error' ? colors.red : colors.muted,
                },
              ]}
            >
              {draftHintText}
            </Text>
          ) : null}

          <Button
            icon={Check}
            label={copy.saveNote}
            disabled={!valid}
            onPress={handleSave}
          />
        </ScrollView>

        {/* 键盘展开时在键盘正上方常驻轻量化辅助条：实时字数、一键收起键盘与快捷保存 */}
        {keyboardVisible ? (
          <View
            style={[
              styles.spread,
              {
                paddingHorizontal: 16,
                paddingTop: 8,
                paddingBottom: Platform.OS === 'android' ? 14 : 8,
                backgroundColor: colors.white,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderColor: colors.line,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                style={[styles.caption, { fontVariant: ['tabular-nums'] }]}
              >
                {bodyCount} / 5000
              </Text>
              {!editing && hasDraftContent && draftHintText ? (
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: 11,
                    lineHeight: 15,
                    color:
                      draftStatus === 'error' ? colors.red : colors.muted,
                  }}
                >
                  {draftHintText}
                </Text>
              ) : null}
            </View>
            <View style={[styles.row, { gap: 4 }]}>
              <Button
                plain
                label={copy.hideKeyboard}
                onPress={() => Keyboard.dismiss()}
              />
              <Button
                soft
                icon={Check}
                label={copy.saveShort}
                disabled={!valid}
                onPress={handleSave}
              />
            </View>
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  )
}
