/**
 * 个人随笔与日记创作/编辑页（/news/compose）
 *
 * 功能与交互约束：
 * 1. 支持新建与编辑已有随笔（通过路由参数 id 区分），提供标题、分类标签、本机相册/拍照/内置画报配图与多行正文编辑；
 * 2. 双端键盘避让闭环：实时订阅系统键盘高度收缩滚动视口（兼容 iOS 与 Android Edge-to-Edge），
 *    正文聚焦、键盘弹起及多行输入换行时自动平滑滚动到光标可见区，并在键盘上方常驻字数、收起键盘与快捷保存工具栏；
 * 3. 新建模式下自动防抖缓存未发布草稿（含已选本机封面）至 SQLite（noteDraft），意外退出或冷启重进自动恢复；
 * 4. 未保存离开时通过自定义 SheetDialog 确认，支持「保留草稿离开」或「放弃草稿」。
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
  NOTE_CATEGORIES,
  readNoteDraft,
  saveLocalNote,
  saveNoteDraft,
  validateNote,
  type NoteCategory,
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
import { back } from '../library/shared'
import { copy } from './copy'

const coverChoices = [0, 1, 2, 3, 4, 6, 7, 11, 13, 14]
const categoryOptions = NOTE_CATEGORIES.map((c) => ({ value: c, label: c }))

export default function NoteEditor() {
  const { id } = useLocalSearchParams<{ id?: string }>()
  const existing = typeof id === 'string' ? findLocalNote(id) : undefined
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
  const [allowLeave, setAllowLeave] = useState(false)
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  const savedFlag = useRef(false)
  const scrollRef = useRef<ScrollViewInstance>(null)
  const bodyInputRef = useRef<TextInputInstance>(null)
  const bodyFocusedRef = useRef(false)
  const bodyBlockYRef = useRef(0)
  const bodySelectionEndRef = useRef(initial.body.length)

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
        setTimeout(() => scrollBodyIntoView(body.length > 80), 60)
      }
    })
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0)
    })
    return () => {
      showSub.remove()
      hideSub.remove()
    }
  }, [insets.bottom, scrollBodyIntoView, body.length])

  // 新建随笔时自动防抖缓存草稿到本地 SQLite，防止意外退出丢字或丢封面
  useEffect(() => {
    if (editing || savedFlag.current) return
    const timer = setTimeout(() => {
      saveNoteDraft({ title, body, channel, pic, coverUri })
    }, 350)
    return () => clearTimeout(timer)
  }, [editing, title, body, channel, pic, coverUri])

  const dirty = editing
    ? title.trim() !== existing?.title ||
      body.trim() !== existing?.body ||
      channel !== existing?.channel ||
      pic !== existing?.pic ||
      coverUri !== existing?.coverUri
    : Boolean(title.trim() || body.trim() || coverUri)

  usePreventRemove(dirty && !allowLeave, ({ repeat }) => {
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
        if (!editing) saveNoteDraft({ title, body, channel, pic, coverUri })
        setAllowLeave(true)
        repeat()
      })
  })

  async function handlePickCover(picker: () => Promise<PickCoverResult>) {
    if (pickingCover) return
    Keyboard.dismiss()
    setPickingCover(true)
    try {
      const res = await picker()
      if (res.status === 'picked') {
        const prev = coverUri
        setCoverUri(res.uri)
        // 若替换的是未落盘的新选临时封面（非已保存笔记的原封面），顺手回收旧副本
        if (prev && prev !== existing?.coverUri) {
          void deleteNoteCoverFile(prev)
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
      } else if (res.status === 'error') {
        toast.show({ title: copy.coverPickError, tone: 'error' })
      }
    } finally {
      setPickingCover(false)
    }
  }

  function clearCustomCover() {
    const prev = coverUri
    setCoverUri(undefined)
    if (prev && prev !== existing?.coverUri) {
      void deleteNoteCoverFile(prev)
    }
  }

  function dropDraft() {
    Keyboard.dismiss()
    const prev = coverUri
    clearNoteDraft()
    setTitle('')
    setBody('')
    setChannel('随笔')
    setPic(7)
    setCoverUri(undefined)
    setRestoredDraft(false)
    if (prev && prev !== existing?.coverUri) {
      void deleteNoteCoverFile(prev)
    }
    toast.show({ title: copy.draftClear, tone: 'info', duration: 1800 })
  }

  function handleSave() {
    Keyboard.dismiss()
    const check = validateNote({ title, body })
    if (!check.ok) {
      toast.show({ title: copy.noteSaveFail, tone: 'error' })
      return
    }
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
      toast.show({ title: copy.noteSaveFail, tone: 'error' })
      return
    }
    if (previousSavedCover && previousSavedCover !== coverUri) {
      void deleteNoteCoverFile(previousSavedCover)
    }
    savedFlag.current = true
    setAllowLeave(true)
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
  }

  const valid = validateNote({ title, body }).ok
  const bodyCount = Array.from(body).length
  const keyboardVisible = keyboardHeight > 0
  const gutter = pageGutter(width)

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
            {!editing && (title.trim() || body.trim() || coverUri) ? (
              <Button
                plain
                danger
                icon={Trash}
                label={copy.draftClear}
                onPress={dropDraft}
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
            onChangeText={setTitle}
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
              onChange={setChannel}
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
                    onPress={clearCustomCover}
                  />
                </View>
              </Card>
            ) : null}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10, paddingVertical: 2 }}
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
                      if (coverUri) clearCustomCover()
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
              onChangeText={setBody}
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

          {!editing && (title.trim() || body.trim() || coverUri) ? (
            <Text style={[styles.caption, { textAlign: 'center' }]}>
              {copy.draftSavedHint}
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
            <Text style={styles.caption}>
              {bodyCount} / 5000
            </Text>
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
