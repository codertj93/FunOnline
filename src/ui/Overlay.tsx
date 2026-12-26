/**
 * 全局自定义轻量反馈（Toast）与底部确认弹框（SheetDialog）系统
 *
 * 替代生硬的原生 Alert.alert 与零散内联文字气泡：
 * - Toast：悬浮于底栏/迷你播放条之上的品牌深松绿浮层，支持 success / info / error / undo 四种语义，
 *   撤销态附带 UI 线程平滑倒计时进度细线，并同步向读屏播报；
 * - SheetDialog：底部弹簧滑出的自定义编辑部操作面板，支持遮罩点击取消、Android 物理返回键取消、
 *   高危红陶色主操作按钮与触感反馈。
 */
import { useEffect, useSyncExternalStore } from 'react'
import {
  AccessibilityInfo,
  BackHandler,
  ScrollView,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { usePathname } from 'expo-router'
import { usePane } from './Window'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, Close, Retry } from './icons'
import { useFloatingClearance } from './Glass'
import { notifyError, notifySuccess, tapLight, tapMedium } from './haptics'
import { SpringPressable } from './Motion'
import { useTheme } from './theme'
import { w } from './words'

export type ToastTone = 'success' | 'info' | 'error' | 'undo'

export type ToastOptions = {
  title: string
  subtitle?: string
  tone?: ToastTone
  actionLabel?: string
  onAction?: () => void
  duration?: number
}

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
  show(options: ToastOptions) {
    clearTimeout(toastTimer)
    const duration =
      options.duration ?? (options.tone === 'undo' ? 5000 : 2400)
    const id = ++sequence
    toastState = { ...options, duration, id }
    emitToast()
    AccessibilityInfo.announceForAccessibility(
      options.subtitle ? `${options.title}，${options.subtitle}` : options.title,
    )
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

function ToastView({ item }: { item: NonNullable<ToastState> }) {
  const route = usePathname()
  const modal = route.startsWith('/photo/') || route === '/player' || route === '/queue'
  const pane = usePane(modal)
  const insets = useSafeAreaInsets()
  const dock = useFloatingClearance(true)
  const floatingBottom = modal ? insets.bottom + 16 : dock
  const translateY = useSharedValue(26)
  const opacity = useSharedValue(0)
  const scale = useSharedValue(0.96)
  const progress = useSharedValue(1)

  useEffect(() => {
    translateY.set(
      withSpring(0, {
        duration: 280,
        dampingRatio: 0.86,
        reduceMotion: ReduceMotion.System,
      }),
    )
    scale.set(
      withSpring(1, {
        duration: 280,
        dampingRatio: 0.88,
        reduceMotion: ReduceMotion.System,
      }),
    )
    opacity.set(withTiming(1, { duration: 180 }))
    if (item.duration) {
      progress.set(1)
      progress.set(
        withTiming(0, { duration: item.duration, easing: Easing.linear }),
      )
    }
  }, [item.id, item.duration, translateY, opacity, scale, progress])

  const cardStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: translateY.get() }, { scale: scale.get() }],
  }))

  const barStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progress.get() }],
  }))

  const isError = item.tone === 'error'
  const isSuccess = item.tone === 'success'
  const isUndo = item.tone === 'undo'

  return (
    <View
      pointerEvents="box-none"
      style={[
        StyleSheet.absoluteFill,
        {
          justifyContent: 'flex-end',
          alignItems: 'center',
          paddingLeft: pane.left + insets.left + 18,
          paddingRight: insets.right + 18,
          paddingBottom: floatingBottom,
          zIndex: 40,
        },
      ]}
    >
      <Animated.View
        accessibilityLiveRegion="polite"
        style={[
          {
            width: '100%',
            maxWidth: 440,
            backgroundColor: isError ? '#3A1912' : '#171F2A',
            borderRadius: 16,
            borderCurve: 'continuous',
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: isError
              ? 'rgba(229, 115, 86, 0.32)'
              : 'rgba(255, 153, 101, 0.16)',
            boxShadow: '0 10px 28px rgba(7, 22, 17, 0.28)',
          },
          cardStyle,
        ]}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingHorizontal: 16,
            paddingVertical: 14,
          }}
        >
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 14,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: isError
                ? 'rgba(229, 115, 86, 0.22)'
                : 'rgba(255, 153, 101, 0.18)',
            }}
          >
            {isError ? (
              <Close size={15} color="#FF9B82" />
            ) : isUndo ? (
              <Retry size={15} color="#FF9965" />
            ) : (
              <Check size={16} color={isSuccess ? '#FF9965' : '#FCFAF5'} />
            )}
          </View>
          <Pressable
            onPress={() => toast.dismiss()}
            style={{ flex: 1, gap: 2 }}
          >
            <Text
              numberOfLines={2}
              style={{
                color: '#FCFAF5',
                fontSize: 15,
                lineHeight: 21,
                fontWeight: '600',
              }}
            >
              {item.title}
            </Text>
            {item.subtitle ? (
              <Text
                numberOfLines={2}
                style={{
                  color: 'rgba(252, 250, 245, 0.72)',
                  fontSize: 13,
                  lineHeight: 18,
                }}
              >
                {item.subtitle}
              </Text>
            ) : null}
          </Pressable>
          {item.actionLabel && item.onAction ? (
            <SpringPressable
              label={item.actionLabel}
              haptic
              onPress={() => {
                const fn = item.onAction
                toast.dismiss()
                fn?.()
              }}
              style={{
                minHeight: 36,
                paddingHorizontal: 14,
                borderRadius: 999,
                backgroundColor: '#FF9965',
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              <Text
                style={{
                  color: '#171F2A',
                  fontSize: 14,
                  fontWeight: '700',
                }}
              >
                {item.actionLabel}
              </Text>
            </SpringPressable>
          ) : null}
        </View>
        {isUndo ? (
          <Animated.View
            style={[
              {
                height: 2.5,
                width: '100%',
                backgroundColor: '#FF9965',
                transformOrigin: 'left',
              },
              barStyle,
            ]}
          />
        ) : null}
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
        { justifyContent: 'flex-end', zIndex: 50 },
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
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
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
              minHeight: 52,
              borderRadius: 14,
              borderCurve: 'continuous',
              backgroundColor: item.destructive ? colors.red : colors.green,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 18,
            }}
          >
            <Text
              style={{
                fontSize: 16,
                fontWeight: '600',
                color: item.destructive ? '#FFFFFF' : colors.onPrimary,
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
              borderRadius: 14,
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

  return (
    <>
      {currentToast ? <ToastView key={currentToast.id} item={currentToast} /> : null}
      {currentDialog ? <SheetDialogView key={currentDialog.id} item={currentDialog} /> : null}
    </>
  )
}
