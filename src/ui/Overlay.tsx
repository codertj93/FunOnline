/**
 * 全局反馈层（src/ui/Overlay.tsx）
 *
 * 设计与无障碍规范：
 * 1. Toast 升级为安全区下方顶部灵动胶囊，绝不遮挡视频中心画面与文章标题；
 *    常规/成功态接入 LiquidSurface 自适应浅/深主题，警示态采用高对比度语义红底白字；
 *    全程保持 pointerEvents="none" 触控完全穿透（不抢占顶栏返回/搜索点击）且允许大字号自然换行，
 *    仅驱动 translateY 弹簧入场与上滑退场，绝不对 LiquidSurface 父容器做 opacity 动画；
 * 2. 确认弹框复用全站统一 BottomSheet 物理原语，具备 38×4 把手、中性暖遮罩、下滑跟手关闭、
 *    平滑退场动画与单关闭锁，避免不同页面出现割裂的弹层手感。
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import {
  AccessibilityInfo,
  Platform,
  ScrollView,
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
import { FullWindowOverlay } from 'react-native-screens'
import { usePathname } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BottomSheet, type SheetDismissHandle } from './BottomSheet'
import { LiquidSurface } from './Glass'
import { usePane } from './Window'
import { Check, Info, Warning } from './icons'
import { notifyError, notifySuccess, tapLight, tapMedium } from './haptics'
import { SpringPressable } from './Motion'
import { radii, useTheme } from './theme'
import { w } from './words'

/** 提示语义同时决定图标、配色与触感。 */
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

const toastIcons = {
  success: Check,
  info: Info,
  error: Warning,
} satisfies Record<ToastTone, typeof Check>

/**
 * 顶部灵动悬浮 Toast 胶囊：
 * - 定位在顶部安全区下方，彻底避免遮挡视频居中画面、文章标题与底部悬浮栏；
 * - 全程 pointerEvents="none" 触控穿透且允许单段文本在大字号下自然换行；
 * - 仅驱动 translateY 弹簧入场与上滑退场，不对其内部 LiquidSurface 施加父级 opacity 动画。
 */
function ToastView({ item }: { item: NonNullable<ToastState> }) {
  const { colors, isDark } = useTheme()
  const route = usePathname()
  const modal =
    route.startsWith('/photo/') ||
    route.startsWith('/video/') ||
    route === '/player' ||
    route === '/queue'
  const pane = usePane(modal)
  const insets = useSafeAreaInsets()
  const tone = item.tone ?? 'info'
  const isError = tone === 'error'
  const StatusIcon = toastIcons[tone]

  const translateY = useSharedValue(-84)

  useEffect(() => {
    translateY.set(
      withSpring(0, {
        duration: 280,
        dampingRatio: 0.86,
        reduceMotion: ReduceMotion.System,
      }),
    )
    const exitDelay = Math.max(260, (item.duration ?? 2200) - 200)
    const exitTimer = setTimeout(() => {
      translateY.set(
        withTiming(-84, {
          duration: 185,
          easing: Easing.out(Easing.cubic),
          reduceMotion: ReduceMotion.System,
        }),
      )
    }, exitDelay)
    return () => clearTimeout(exitTimer)
  }, [item.id, item.duration, translateY])

  const pillAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }))

  const maxPillWidth = Math.min(340, Math.max(0, pane.usable - 32))
  const iconColor = isError
    ? colors.toastErrorInk
    : tone === 'success'
      ? colors.toastAccent
      : colors.toastInk
  const textColor = isError ? colors.toastErrorInk : colors.toastInk
  const pillBody = (
    <View style={styles.toastInner}>
      <StatusIcon size={16} color={iconColor} />
      <Text style={[styles.toastText, { color: textColor }]}>{item.title}</Text>
    </View>
  )

  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        pane.frame,
        {
          justifyContent: 'flex-start',
          alignItems: 'center',
          paddingTop: insets.top + 10,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
          zIndex: 999,
          elevation: 999,
        },
      ]}
    >
      <Animated.View style={[{ maxWidth: maxPillWidth }, pillAnimStyle]}>
        {isError ? (
          <View
            style={[
              styles.toastCapsule,
              {
                backgroundColor: colors.toastErrorBg,
                borderColor: 'rgba(255, 255, 255, 0.16)',
                boxShadow: isDark
                  ? '0 8px 24px rgba(0, 0, 0, 0.44)'
                  : '0 6px 18px rgba(178, 47, 36, 0.28)',
              },
            ]}
          >
            {pillBody}
          </View>
        ) : (
          <LiquidSurface
            glassStyle="regular"
            dark={isDark}
            tintColor={
              isDark
                ? 'rgba(29, 35, 45, 0.92)'
                : 'rgba(250, 247, 240, 0.94)'
            }
            style={[
              styles.toastCapsule,
              {
                borderColor: colors.toastBorder,
                boxShadow:
                  Platform.OS === 'ios'
                    ? isDark
                      ? '0 8px 24px rgba(0, 0, 0, 0.42)'
                      : '0 6px 20px rgba(32, 31, 27, 0.11)'
                    : undefined,
              },
            ]}
          >
            {pillBody}
          </LiquidSurface>
        )}
      </Animated.View>
    </View>
  )
}

function SheetDialogView({ item }: { item: NonNullable<DialogState> }) {
  const { colors } = useTheme()
  const dismissRef = useRef<SheetDismissHandle | null>(null)

  const handleClose = useCallback((confirmed: boolean) => {
    if (dismissRef.current) {
      dismissRef.current(() => dialog.close(confirmed))
    } else {
      dialog.close(confirmed)
    }
  }, [])

  return (
    <BottomSheet
      onDismiss={() => dialog.close(false)}
      dismissRef={dismissRef}
      closeLabel={item.cancelLabel ?? w.cancel}
      zIndex={1000}
    >
      <ScrollView
        bounces={false}
        contentContainerStyle={{
          paddingHorizontal: 22,
          paddingTop: 6,
          paddingBottom: 6,
          gap: 16,
        }}
      >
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
              handleClose(true)
            }}
            style={{
              minHeight: 50,
              borderRadius: radii.control,
              borderCurve: 'continuous',
              backgroundColor: item.destructive
                ? colors.dangerFill
                : colors.green,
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
              handleClose(false)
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
            <Text
              style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}
            >
              {item.cancelLabel ?? w.cancel}
            </Text>
          </SpringPressable>
        </View>
      </ScrollView>
    </BottomSheet>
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
      {currentToast ? (
        <ToastView key={currentToast.id} item={currentToast} />
      ) : null}
      {currentDialog ? (
        <SheetDialogView key={currentDialog.id} item={currentDialog} />
      ) : null}
    </>
  )
  // iOS 原生模态位于根导航视图之外，单靠 zIndex 无法覆盖全屏预览。
  return Platform.OS === 'ios' ? (
    <FullWindowOverlay
      unstable_accessibilityContainerViewIsModal={Boolean(currentDialog)}
    >
      {content}
    </FullWindowOverlay>
  ) : (
    content
  )
}

const styles = StyleSheet.create({
  toastCapsule: {
    borderRadius: radii.pill,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 18,
  },
  toastInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  toastText: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
})
