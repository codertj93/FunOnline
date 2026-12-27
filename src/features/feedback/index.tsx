/**
 * 意见反馈页（P2 · 27 表单与 34 模拟回执）
 *
 * 关键规则（PV10）：
 * - 正文 10–500 码点，联系邮箱选填；输入 1–9 字时实时给出剩余字数引导而不误报邮箱格式，
 *   超长或非空邮箱格式错误分别在对应输入项下方独立提示；
 * - 未提交草稿退出时弹出自定义底部确认弹框防止误丢；
 * - 第一期本地演示使用 mockSubmission 模拟提交与超时幂等重试（不发送或留存真实个人信息），
 *   同一草稿超时重试返回同一演示编号，修改正文/邮箱才重新分配操作键。
 */
import { useEffect, useRef, useState } from 'react'
import { TextInput, Text, View } from 'react-native'
import { usePreventRemove } from 'expo-router'
import { validateFeedback } from '@/data/rules'
import { mockSubmission } from '@/data/scenarios'
import { Page, Head, Button, Card, Badge, useTheme } from '@/ui'
import { Check } from '@/ui/icons'
import { dialog, toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { back } from '../library/shared'

export default function Feedback() {
  const { colors: c, styles: s } = useTheme()
  const [body, setBody] = useState('')
  const [email, setEmail] = useState('')
  const [focusField, setFocusField] = useState<'body' | 'email' | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [ticket, setTicket] = useState('')
  const submitter = useRef(mockSubmission())

  // 同一草稿只保留一个定时任务。页面退出后不再弹回执或修改已离开的表单。
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (pending.current !== null) clearTimeout(pending.current)
      pending.current = null
    },
    [],
  )

  usePreventRemove(Boolean((body || email) && !ticket), ({ repeat }) => {
    void dialog
      .confirm({
        title: w.discard,
        message: w.discardMessage,
        confirmLabel: w.drop,
        cancelLabel: w.stay,
        destructive: true,
      })
      .then((confirmed) => {
        if (confirmed) repeat()
      })
  })

  function updateBody(value: string) {
    setBody(value)
    setError('')
    submitter.current = mockSubmission()
  }

  function updateEmail(value: string) {
    setEmail(value)
    setError('')
    submitter.current = mockSubmission()
  }

  function submit() {
    if (pending.current !== null || sending || !validateFeedback(body, email).ok)
      return
    setSending(true)
    setError('')
    const send = submitter.current
    pending.current = setTimeout(() => {
      pending.current = null
      if (send !== submitter.current) {
        setSending(false)
        return
      }
      const receipt = send()
      setSending(false)
      if (!receipt) {
        setError(w.submitError)
        toast.show({ title: w.submitError, tone: 'error' })
        return
      }
      setTicket(receipt)
      setBody('')
      setEmail('')
      submitter.current = mockSubmission()
      toast.show({ title: w.sentMock, tone: 'success' })
    }, 320)
  }

  if (ticket) {
    return (
      <Page>
        <Head title={w.feedback} back={back} />
        <Card style={{ padding: 20, gap: 14, backgroundColor: c.soft }}>
          <View style={s.row}>
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: c.green,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Check size={20} color={c.white} />
            </View>
            <Text style={s.section}>{w.sentMock}</Text>
          </View>
          <View style={s.spread}>
            <Text style={s.note}>{w.localReceipt}</Text>
            <Badge text={ticket} tone="dark" selectable />
          </View>
          <Text style={s.caption}>{w.noSend}</Text>
        </Card>
        <Button label={w.received} onPress={back} />
        <Button soft label={w.newFeedback} onPress={() => setTicket('')} />
      </Page>
    )
  }

  const validation = validateFeedback(body, email)
  const ready = validation.ok
  const count = validation.length
  const showRemaining = count > 0 && validation.bodyError === 'tooShort'
  const showTooLong = validation.bodyError === 'tooLong'

  return (
    <Page>
      <Head title={w.feedback} back={back} />
      <Card style={{ padding: 14, backgroundColor: c.soft }}>
        <Text style={[s.note, { color: c.ink }]}>{w.unavailable}</Text>
      </Card>
      <View style={{ gap: 8 }}>
        <TextInput
          editable={!sending}
          multiline
          style={[
            s.input,
            {
              minHeight: 168,
              textAlignVertical: 'top',
              borderWidth: focusField === 'body' ? 1.5 : 1,
              borderColor: showTooLong
                ? c.red
                : focusField === 'body'
                  ? c.green
                  : c.line,
            },
          ]}
          accessibilityLabel={w.message}
          placeholder={w.message}
          placeholderTextColor={c.muted}
          value={body}
          onFocus={() => setFocusField('body')}
          onBlur={() => setFocusField(null)}
          onChangeText={updateBody}
        />
        <View style={s.spread}>
          <Text style={s.caption}>{w.message}</Text>
          <Text style={[s.caption, showTooLong && { color: c.red }]}>
            {count} / 500
          </Text>
        </View>
        {showRemaining ? (
          <Text style={[s.note, { color: c.muted }]}>
            {w.feedbackRemaining(validation.remaining)}
          </Text>
        ) : showTooLong ? (
          <Text style={[s.note, { color: c.red }]}>
            {w.feedbackTooLong(validation.overBy)}
          </Text>
        ) : null}
      </View>
      <View style={{ gap: 8 }}>
        <TextInput
          editable={!sending}
          style={[
            s.input,
            {
              borderWidth: focusField === 'email' ? 1.5 : 1,
              borderColor: validation.emailError
                ? c.red
                : focusField === 'email'
                  ? c.green
                  : c.line,
            },
          ]}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={w.mail}
          placeholder={w.mail}
          placeholderTextColor={c.muted}
          value={email}
          onFocus={() => setFocusField('email')}
          onBlur={() => setFocusField(null)}
          onChangeText={updateEmail}
        />
        {validation.emailError ? (
          <Text style={[s.note, { color: c.red }]}>
            {w.feedbackEmailInvalid}
          </Text>
        ) : null}
      </View>
      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[s.note, { color: c.red }]}
        >
          {error}
        </Text>
      ) : null}
      <Button
        loading={sending}
        disabled={!ready || sending}
        label={sending ? w.sending : w.sendMock}
        onPress={submit}
      />
    </Page>
  )
}
