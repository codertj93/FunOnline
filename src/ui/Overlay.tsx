/** 全局反馈层。Toast 只播报状态，需用户决策的操作由页面或底部确认框承接。 */
import { useEffect, useSyncExternalStore } from 'react'
import {
  AccessibilityInfo,
  BackHandler,
  ScrollView,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import Animated, {
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { FullWindowOverlay } from 'react-native-screens'
import { usePathname } from 'expo-router'
import { usePane } from './Window'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, Info, Warning } from './icons'
import { notifyError, notifySuccess, tapLight, tapMedium } from './haptics'
import { SpringPressable } from './Motion'
import { radii, useTheme } from './theme'
import { w } from './words'

/** 提示语义同时决定图标与触感。 */
export type ToastTone = 'success' | 'info' | 'error'

/** 仅展示单段文本，时长按毫秒计。 */
export type ToastOptions = {
  title: string
  tone?: ToastTone
  duration?: number
}

/** 需要明确确认或取消的操作参数。 */
export type DialogOptions = {
  title: string
  message?: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
}

type ToastState = (ToastOptions & { id: number }) | null
type DialogState =
  | (DialogOptions & { id: number; resolve: (confirmed: boolean) => void })
  | null

let toastState: ToastState = null
let dialogState: DialogState = null
let sequence = 0
let toastTimer: ReturnType<typeof setTimeout> | undefined

const toastListeners = new Set<() => void>()
const dialogListeners = new Set<() => void>()

function emitToast() {
  toastListeners.forEach((fn) => fn())
}

function emitDialog() {
  dialogListeners.forEach((fn) => fn())
}

/** 全局 Toast 控制器，可在任意页面或平台回调中直接触发 */
export const toast = {
  /** 新提示替换旧提示，过期回调只能关闭自己。 */
  show(options: ToastOptions) {
    clearTimeout(toastTimer)
    const duration = options.duration ?? 2200
    const id = ++sequence
    toastState = { ...options, duration, id }
    emitToast()
    AccessibilityInfo.announceForAccessibility(options.title)
    if (options.tone === 'success') notifySuccess()
    else if (options.tone === 'error') notifyError()
    else tapLight()
    toastTimer = setTimeout(() => {
      if (toastState?.id === id) {
        toastState = null
        emitToast()
      }
    }, duration)
  },
  /** 页面主动结束当前提示时一并释放计时器。 */
  dismiss() {
    clearTimeout(toastTimer)
    if (toastState) {
      toastState = null
      emitToast()
    }
  },
}

/** 全局底部确认弹框控制器，返回 Promise<boolean> 便于在异步交互流中 await */
export const dialog = {
  confirm(options: DialogOptions): Promise<boolean> {
    if (dialogState) {
      dialogState.resolve(false)
    }
    return new Promise<boolean>((resolve) => {
      dialogState = { ...options, id: ++sequence, resolve }
      emitDialog()
    })
  },
  close(confirmed: boolean) {
    const current = dialogState
    if (!current) return
    dialogState = null
    emitDialog()
    current.resolve(confirmed)
  },
}

function subscribeToast(fn: () => void) {
  toastListeners.add(fn)
  return () => {
    toastListeners.delete(fn)
  }
}

function subscribeDialog(fn: () => void) {
  dialogListeners.add(fn)
  return () => {
    dialogListeners.delete(fn)
  }
}

const toastIcons = { success: Check, info: Info, error: Warning } satisfies Record<ToastTone, typeof Check>

/** 外层限制安全区，图标保持原尺寸，文本用剩余空间自然换行。 */
function ToastView({ item }: { item: NonNullable<ToastState> }) {
  const route = usePathname()
  const modal = route.startsWith('/photo/') || route === '/player' || route === '/queue'
  const pane = usePane(modal)
  const insets = useSafeAreaInsets()
  const tone = item.tone ?? 'info'
  const StatusIcon = toastIcons[tone]

  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        pane.frame,
        {
          justifyContent: 'center',
          alignItems: 'center',
          paddingLeft: insets.left + 24,
          paddingRight: insets.right + 24,
          zIndex: 999,
          elevation: 999,
        },
      ]}
    >
      <Animated.View
        entering={FadeIn.duration(150).reduceMotion(ReduceMotion.System)}
        style={{
          maxWidth: Math.min(300, Math.max(0, pane.usable - 48)),
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 16,
          paddingVertical: 11,
          backgroundColor: tone === 'error' ? '#3A1912' : '#161C26',
          borderRadius: 16,
          borderCurve: 'continuous',
          elevation: 24,
          boxShadow: '0 6px 18px rgba(7, 16, 26, 0.22)',
        }}
      >
        <StatusIcon size={16} color={tone === 'info' ? '#FCFAF5' : '#FFAA82'} />
        <Text
          style={{
            flexShrink: 1,
            color: '#FCFAF5',
            fontSize: 14,
            lineHeight: 20,
            fontWeight: '600',
          }}
        >
          {item.title}
        </Text>
      </Animated.View>
    </View>
  )
}

function SheetDialogView({ item }: { item: NonNullable<DialogState> }) {
  const { colors, isDark } = useTheme()
  const insets = useSafeAreaInsets()
  const pane = usePane(true)
  const backdrop = useSharedValue(0)
  const translateY = useSharedValue(180)

  useEffect(() => {
    Keyboard.dismiss()
    backdrop.set(withTiming(1, { duration: 200 }))
    translateY.set(
      withSpring(0, {
        duration: 300,
        dampingRatio: 0.88,
        reduceMotion: ReduceMotion.System,
      }),
    )
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      dialog.close(false)
      return true
    })
    return () => sub.remove()
  }, [item.id, backdrop, translateY])

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdrop.get(),
  }))

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }))

  return (
    <View
      accessibilityViewIsModal
      style={[
        StyleSheet.absoluteFill,
        { justifyContent: 'flex-end', zIndex: 1000, elevation: 1000 },
      ]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: 'rgba(8, 22, 17, 0.48)' },
          backdropStyle,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={item.cancelLabel ?? w.cancel}
          onPress={() => dialog.close(false)}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <View pointerEvents="box-none" style={[pane.frame, {flex: 1, justifyContent: 'flex-end', paddingHorizontal: Math.max(insets.left, insets.right)}]}>
      <Animated.View
        style={[
          {
            width: '100%',
            maxHeight: Math.max(100, pane.height - insets.top - 12),
            maxWidth: 480,
            alignSelf: 'center',
            backgroundColor: colors.sheet,
            borderTopLeftRadius: radii.sheet,
            borderTopRightRadius: radii.sheet,
            borderCurve: 'continuous',
            borderTopWidth: isDark ? StyleSheet.hairlineWidth : 0,
            borderColor: colors.line,
            boxShadow: '0 -8px 32px rgba(8, 22, 17, 0.24)',
          },
          sheetStyle,
        ]}
      >
        <ScrollView
          bounces={false}
          contentContainerStyle={{paddingHorizontal: 22, paddingTop: 12, paddingBottom: Math.max(24, insets.bottom + 16), gap: 16}}
        >
        <View
          style={{
            width: 38,
            height: 4,
            borderRadius: 999,
            backgroundColor: colors.line,
            alignSelf: 'center',
            marginBottom: 4,
          }}
        />
        <View style={{ gap: 8 }}>
          <Text
            accessibilityRole="header"
            style={{
              fontSize: 21,
              lineHeight: 28,
              fontWeight: '700',
              color: colors.ink,
            }}
          >
            {item.title}
          </Text>
          {item.message ? (
            <Text
              style={{
                fontSize: 15,
                lineHeight: 23,
                color: colors.muted,
              }}
            >
              {item.message}
            </Text>
          ) : null}
        </View>
        <View style={{ gap: 10, marginTop: 4 }}>
          <SpringPressable
            label={item.confirmLabel}
            onPress={() => {
              if (item.destructive) tapMedium()
              else tapLight()
              dialog.close(true)
            }}
            style={{
              minHeight: 50,
              borderRadius: radii.control,
              borderCurve: 'continuous',
              backgroundColor: item.destructive ? colors.dangerFill : colors.green,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 18,
            }}
          >
            <Text
              style={{
                fontSize: 16,
                fontWeight: '600',
                color: item.destructive ? colors.onDanger : colors.onPrimary,
              }}
            >
              {item.confirmLabel}
            </Text>
          </SpringPressable>
          <SpringPressable
            label={item.cancelLabel ?? w.cancel}
            onPress={() => {
              tapLight()
              dialog.close(false)
            }}
            style={{
              minHeight: 50,
              borderRadius: radii.control,
              borderCurve: 'continuous',
              backgroundColor: colors.sheetButton,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 18,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>
              {item.cancelLabel ?? w.cancel}
            </Text>
          </SpringPressable>
        </View>
        </ScrollView>
      </Animated.View>
      </View>
    </View>
  )
}

/**
 * 根布局挂载点：承载全局 Toast 与底部确认弹框，确保凌驾于 TabBar、Mini 播放条与所有页面之上。
 */
export function OverlayHost() {
  const currentToast = useSyncExternalStore(
    subscribeToast,
    () => toastState,
    () => null,
  )
  const currentDialog = useSyncExternalStore(
    subscribeDialog,
    () => dialogState,
    () => null,
  )

  if (!currentToast && !currentDialog) return null
  const content = (
    <>
      {currentToast ? <ToastView key={currentToast.id} item={currentToast} /> : null}
      {currentDialog ? <SheetDialogView key={currentDialog.id} item={currentDialog} /> : null}
    </>
  )
  // iOS 原生模态位于根导航视图之外，单靠 zIndex 无法覆盖全屏预览。
  return Platform.OS === 'ios' ? (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal={Boolean(currentDialog)}>
      {content}
    </FullWindowOverlay>
  ) : content
}
