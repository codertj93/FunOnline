/**
 * 个人随笔与日记创作/编辑页（/news/compose）
 *
 * 功能与交互约束：
 * 1. 支持新建与编辑已有随笔（通过路由参数 id 区分），提供标题、分类标签、本机相册/拍照/内置画报配图与多行正文编辑；
 * 2. 新建模式下自动防抖缓存未发布草稿（含已选本机封面）至 SQLite（noteDraft），意外退出或冷启重进自动恢复；
 * 3. 未保存离开时通过自定义 SheetDialog 确认，支持「保留草稿离开」或「放弃草稿」；
 * 4. 全量使用 src/ui 标准化控件（Page / Head / TextField / ChoicePills / Button / Card）并响应日夜主题。
 */
import { useEffect, useRef, useState } from 'react'
import { Linking, ScrollView, Text, View } from 'react-native'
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
  Page,
  Picture,
  TextField,
  useTheme,
} from '@/ui'
import { Camera, Check, Landscape, Trash } from '@/ui/icons'
import { SpringPressable } from '@/ui/Motion'
import { dialog, toast } from '@/ui/Overlay'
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
  const savedFlag = useRef(false)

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
        toast.show({
          title: copy.cameraDenied,
          tone: 'error',
          actionLabel: w.settings,
          onAction: () => void Linking.openSettings(),
        })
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

  return (
    <Page
      bottom
      navigation={
        <View style={{ paddingHorizontal: 16, paddingVertical: 4 }}>
          <Head title={editing ? copy.editNote : copy.writeNote} back={back}>
            {!editing && (title.trim() || body.trim() || coverUri) ? (
              <Button
                plain
                danger
                icon={Trash}
                label={copy.draftClear}
                onPress={dropDraft}
              />
            ) : null}
          </Head>
        </View>
      }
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
            <Picture src={{ uri: coverUri }} ratio={1.6} radius={10} />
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
                  borderRadius: 12,
                  borderCurve: 'continuous',
                  padding: 2,
                  borderWidth: 2,
                  borderColor: active ? colors.green : 'transparent',
                }}
              >
                <Picture src={art[idx]} ratio={1} radius={9} />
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

      <TextField
        label={copy.noteBodyLabel}
        value={body}
        onChangeText={setBody}
        placeholder={copy.noteBodyHint}
        multiline
        minHeight={220}
        maxLength={5000}
      />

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
    </Page>
  )
}
