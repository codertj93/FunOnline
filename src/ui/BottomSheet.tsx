/**
 * 全站统一底部抽屉（BottomSheet）与横屏侧抽屉（SideDrawer）物理原语（src/ui/BottomSheet.tsx）
 *
 * 设计与交互约束：
 * 1. 自动响应浅色 / 深色全局主题（也可通过 dark 显式覆写用于沉浸式全屏场景）；
 * 2. 顶部内置 38×4 居中拖拽把手（Grabber），通过 RNGH UI 线程手势支持单指下拉关闭（含上拉橡皮筋阻尼、速度阈值与弹回），
 *    并与滚动区手势清晰隔离，避免误触；
 * 3. 入场采用弹簧过渡、退场采用干脆的立方缓出，通过 dismissRef 允许内部操作按钮先完成退场动画再执行回调；
 * 4. 全路径（遮罩点击、拖拽关闭、关闭按钮、Android 硬件返回键、无障碍 Escape）共享 closingRef / closingSV 单关闭锁，
 *    杜绝重复触发回调或二次退栈；
 * 5. 严格适配 ReduceMotion.System 与安全区 insets，不依赖原生 RN Modal 避免 Android 导航栏变色或横屏方向冲突。
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import {
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Close } from './icons'
import { tapLight } from './haptics'
import {
  cinemaPalette,
  darkPalette,
  lightPalette,
  radii,
  useTheme,
} from './theme'
import { usePane } from './Window'
import { w } from './words'

/** 命令式带退场动画关闭函数：可选传入动画结束后执行的回调（如提交选项或 resolve 确认框）。 */
export type SheetDismissHandle = (afterDismiss?: () => void) => void

export type BottomSheetProps = {
  /** 退场动画完成后回调（当未提供 afterDismiss 时执行） */
  onDismiss: () => void
  /** 可选命令式关闭引用，便于内部按钮触发平滑退场 */
  dismissRef?: MutableRefObject<SheetDismissHandle | null>
  /** 可选顶部标题；提供时在把手下方渲染统一标题栏与关闭按钮 */
  title?: string
  /** 遮罩与关闭按钮的无障碍标签 */
  closeLabel?: string
  /** 是否显示顶部 38×4 居中拖拽把手，默认 true */
  showHandle?: boolean
  /** 是否在标题栏右侧渲染圆角关闭按钮，默认在有 title 时为 true */
  showCloseButton?: boolean
  /** 可选强制深浅模式；不传时自动跟随全局 useTheme() */
  dark?: boolean
  /** 抽屉最大宽度（平板/横屏居中收敛），默认 480 */
  maxWidth?: number
  /** 抽屉最大高度 */
  maxHeight?: DimensionValue
  /** 层级，默认 1000 */
  zIndex?: number
  /** 底部安全区附加留白，默认 16 */
  bottomPadding?: number
  /** 是否为模态根层使用全屏 pane（默认 true） */
  modalPane?: boolean
  /** 自定义抽屉内容区样式 */
  contentStyle?: StyleProp<ViewStyle>
  children: ReactNode
}

const SHEET_ENTER_SPRING = {
  duration: 300,
  dampingRatio: 0.88,
  reduceMotion: ReduceMotion.System,
}

const SHEET_REBOUND_SPRING = {
  duration: 240,
  dampingRatio: 0.9,
  reduceMotion: ReduceMotion.System,
}

const SHEET_DISMISS_DISTANCE = 84
const SHEET_DISMISS_VELOCITY = 680

export function BottomSheet({
  onDismiss,
  dismissRef,
  title,
  closeLabel,
  showHandle = true,
  showCloseButton,
  dark,
  maxWidth = 480,
  maxHeight,
  zIndex = 1000,
  bottomPadding = 16,
  modalPane = true,
  contentStyle,
  children,
}: BottomSheetProps) {
  const { isDark } = useTheme()
  const night = dark ?? isDark
  const palette = night ? darkPalette : lightPalette
  const insets = useSafeAreaInsets()
  const pane = usePane(modalPane)

  const backdrop = useSharedValue(0)
  const translateY = useSharedValue(340)
  const closingSV = useSharedValue(false)
  const closingRef = useRef(false)
  const [dragDismissed, setDragDismissed] = useState(false)
  const onDismissRef = useRef(onDismiss)
  useEffect(() => {
    onDismissRef.current = onDismiss
  }, [onDismiss])

  useEffect(() => {
    if (!dragDismissed || closingRef.current) return
    closingRef.current = true
    onDismissRef.current()
  }, [dragDismissed])

  const finishClose = useCallback((afterDismiss?: () => void) => {
    if (afterDismiss) afterDismiss()
    else onDismissRef.current()
  }, [])

  const closeWithAnimation = useCallback<SheetDismissHandle>(
    (afterDismiss) => {
      if (closingRef.current) return
      closingRef.current = true
      closingSV.set(true)
      backdrop.set(
        withTiming(0, {
          duration: 160,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
      )
      translateY.set(
        withTiming(
          380,
          {
            duration: 185,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.System,
          },
          (finished) => {
            if (finished) scheduleOnRN(finishClose, afterDismiss)
          },
        ),
      )
    },
    [backdrop, closingSV, finishClose, translateY],
  )

  useEffect(() => {
    if (!dismissRef) return
    dismissRef.current = closeWithAnimation
    return () => {
      if (dismissRef.current === closeWithAnimation) {
        dismissRef.current = null
      }
    }
  }, [dismissRef, closeWithAnimation])

  useEffect(() => {
    Keyboard.dismiss()
    backdrop.set(
      withTiming(1, {
        duration: 200,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      }),
    )
    translateY.set(withSpring(0, SHEET_ENTER_SPRING))

    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeWithAnimation()
      return true
    })
    return () => backSub.remove()
  }, [backdrop, closeWithAnimation, translateY])

  // 顶部把手与标题栏区域支持单指下滑关闭，向上拖拽给予轻柔橡皮筋阻尼。
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .maxPointers(1)
        .activeOffsetY(6)
        .failOffsetX([-18, 18])
        .onUpdate((e) => {
          'worklet'
          if (closingSV.get()) return
          if (e.translationY >= 0) {
            translateY.set(e.translationY)
            const ratio = Math.max(0, 1 - e.translationY / 320)
            backdrop.set(ratio)
          } else {
            translateY.set(e.translationY * 0.16)
          }
        })
        .onEnd((e, success) => {
          'worklet'
          if (!success || closingSV.get()) return
          if (
            e.translationY > SHEET_DISMISS_DISTANCE ||
            e.velocityY > SHEET_DISMISS_VELOCITY
          ) {
            closingSV.set(true)
            backdrop.set(
              withTiming(0, {
                duration: 160,
                easing: Easing.out(Easing.quad),
                reduceMotion: ReduceMotion.System,
              }),
            )
            translateY.set(
              withTiming(
                380,
                {
                  duration: 185,
                  easing: Easing.out(Easing.cubic),
                  reduceMotion: ReduceMotion.System,
                },
                (finished) => {
                  if (finished) scheduleOnRN(setDragDismissed, true)
                },
              ),
            )
          } else {
            backdrop.set(
              withTiming(1, {
                duration: 180,
                reduceMotion: ReduceMotion.System,
              }),
            )
            translateY.set(withSpring(0, SHEET_REBOUND_SPRING))
          }
        }),
    [backdrop, closingSV, translateY],
  )

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdrop.get(),
  }))

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }))

  const resolvedMaxHeight: DimensionValue =
    maxHeight ?? Math.max(160, pane.height - insets.top - 16)
  const resolvedCloseLabel = closeLabel ?? w.close
  const renderCloseBtn = showCloseButton ?? Boolean(title)

  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={() => closeWithAnimation()}
      style={[
        StyleSheet.absoluteFill,
        { justifyContent: 'flex-end', zIndex, elevation: zIndex },
      ]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: palette.scrimBackdrop },
          backdropStyle,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={resolvedCloseLabel}
          onPress={() => {
            tapLight()
            closeWithAnimation()
          }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <View
        pointerEvents="box-none"
        style={[
          pane.frame,
          {
            flex: 1,
            justifyContent: 'flex-end',
            paddingHorizontal: Math.max(insets.left, insets.right),
          },
        ]}
      >
        <Animated.View
          style={[
            styles.sheetSurface,
            {
              maxWidth,
              maxHeight: resolvedMaxHeight,
              backgroundColor: palette.sheet,
              borderTopWidth: night ? StyleSheet.hairlineWidth : StyleSheet.hairlineWidth,
              borderColor: palette.line,
              paddingBottom: Math.max(bottomPadding, insets.bottom + 12),
              boxShadow: night
                ? '0 -10px 32px rgba(0, 0, 0, 0.45)'
                : '0 -8px 28px rgba(18, 17, 15, 0.14)',
            },
            sheetStyle,
          ]}
        >
          {showHandle || title ? (
            <GestureDetector gesture={panGesture}>
              <View style={styles.dragZone}>
                {showHandle ? (
                  <View
                    style={[
                      styles.grabber,
                      { backgroundColor: palette.sheetHandle },
                    ]}
                  />
                ) : null}
                {title ? (
                  <View style={styles.headerRow}>
                    <Text
                      accessibilityRole="header"
                      numberOfLines={1}
                      style={[styles.headerTitle, { color: palette.ink }]}
                    >
                      {title}
                    </Text>
                    {renderCloseBtn ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={resolvedCloseLabel}
                        onPress={() => {
                          tapLight()
                          closeWithAnimation()
                        }}
                        style={({ pressed }) => [
                          styles.closeBtn,
                          {
                            backgroundColor: palette.sheetButton,
                            opacity: pressed ? 0.72 : 1,
                          },
                        ]}
                      >
                        <Close size={17} color={palette.muted} />
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </GestureDetector>
          ) : null}

          <View style={[styles.contentWrap, contentStyle]}>{children}</View>
        </Animated.View>
      </View>
    </View>
  )
}

export type SideDrawerProps = {
  /** 退场动画完成后回调 */
  onDismiss: () => void
  /** 命令式退场句柄 */
  dismissRef?: MutableRefObject<SheetDismissHandle | null>
  /** 抽屉标题 */
  title: string
  /** 关闭按钮无障碍文案 */
  closeLabel?: string
  /** 抽屉宽度，默认 264 */
  width?: number
  /** 安全区内边距（横屏下可由播放器传入锁定安全区） */
  insets?: { top: number; bottom: number; right: number }
  /** 层级，默认 80 */
  zIndex?: number
  children: ReactNode
}

/**
 * 沉浸式横屏右侧抽屉（SideDrawer）
 * 用于全屏视频播放的倍速 / 清晰度面板：保留暗幕玻璃通透质感，支持右滑手势与弹簧进退场，
 * 与竖屏 BottomSheet 共享单关闭锁规范。
 */
export function SideDrawer({
  onDismiss,
  dismissRef,
  title,
  closeLabel,
  width = 264,
  insets,
  zIndex = 80,
  children,
}: SideDrawerProps) {
  const sysInsets = useSafeAreaInsets()
  const topInset = insets?.top ?? sysInsets.top
  const bottomInset = insets?.bottom ?? sysInsets.bottom
  const rightInset = insets?.right ?? sysInsets.right

  const backdrop = useSharedValue(0)
  const translateX = useSharedValue(width + 32)
  const closingSV = useSharedValue(false)
  const closingRef = useRef(false)
  const [dragDismissed, setDragDismissed] = useState(false)
  const onDismissRef = useRef(onDismiss)
  useEffect(() => {
    onDismissRef.current = onDismiss
  }, [onDismiss])

  useEffect(() => {
    if (!dragDismissed || closingRef.current) return
    closingRef.current = true
    onDismissRef.current()
  }, [dragDismissed])

  const finishClose = useCallback((afterDismiss?: () => void) => {
    if (afterDismiss) afterDismiss()
    else onDismissRef.current()
  }, [])

  const closeWithAnimation = useCallback<SheetDismissHandle>(
    (afterDismiss) => {
      if (closingRef.current) return
      closingRef.current = true
      closingSV.set(true)
      backdrop.set(
        withTiming(0, {
          duration: 150,
          reduceMotion: ReduceMotion.System,
        }),
      )
      translateX.set(
        withTiming(
          width + 32,
          {
            duration: 175,
            easing: Easing.out(Easing.cubic),
            reduceMotion: ReduceMotion.System,
          },
          (finished) => {
            if (finished) scheduleOnRN(finishClose, afterDismiss)
          },
        ),
      )
    },
    [backdrop, closingSV, finishClose, translateX, width],
  )

  useEffect(() => {
    if (!dismissRef) return
    dismissRef.current = closeWithAnimation
    return () => {
      if (dismissRef.current === closeWithAnimation) {
        dismissRef.current = null
      }
    }
  }, [dismissRef, closeWithAnimation])

  useEffect(() => {
    backdrop.set(
      withTiming(1, { duration: 180, reduceMotion: ReduceMotion.System }),
    )
    translateX.set(withSpring(0, SHEET_ENTER_SPRING))

    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeWithAnimation()
      return true
    })
    return () => backSub.remove()
  }, [backdrop, closeWithAnimation, translateX])

  // 右滑手势关闭横屏侧抽屉，与内部纵向列表滚动正交隔离。
  const swipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .maxPointers(1)
        .activeOffsetX(8)
        .failOffsetY([-18, 18])
        .onUpdate((e) => {
          'worklet'
          if (closingSV.get()) return
          if (e.translationX >= 0) {
            translateX.set(e.translationX)
            backdrop.set(Math.max(0, 1 - e.translationX / (width + 20)))
          } else {
            translateX.set(e.translationX * 0.14)
          }
        })
        .onEnd((e, success) => {
          'worklet'
          if (!success || closingSV.get()) return
          if (e.translationX > 72 || e.velocityX > 620) {
            closingSV.set(true)
            backdrop.set(
              withTiming(0, {
                duration: 150,
                reduceMotion: ReduceMotion.System,
              }),
            )
            translateX.set(
              withTiming(
                width + 32,
                {
                  duration: 175,
                  easing: Easing.out(Easing.cubic),
                  reduceMotion: ReduceMotion.System,
                },
                (finished) => {
                  if (finished) scheduleOnRN(setDragDismissed, true)
                },
              ),
            )
          } else {
            backdrop.set(
              withTiming(1, {
                duration: 160,
                reduceMotion: ReduceMotion.System,
              }),
            )
            translateX.set(withSpring(0, SHEET_REBOUND_SPRING))
          }
        }),
    [backdrop, closingSV, translateX, width],
  )

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdrop.get(),
  }))
  const drawerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.get() }],
  }))
  const resolvedCloseLabel = closeLabel ?? w.close

  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={() => closeWithAnimation()}
      style={[StyleSheet.absoluteFill, { zIndex, elevation: zIndex }]}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: 'rgba(5, 7, 11, 0.44)' },
          backdropStyle,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={resolvedCloseLabel}
          onPress={() => {
            tapLight()
            closeWithAnimation()
          }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>

      <GestureDetector gesture={swipeGesture}>
        <Animated.View
          style={[
            styles.sideDrawer,
            {
              width: width + Math.max(rightInset, 16),
              paddingTop: Math.max(topInset + 10, 18),
              paddingBottom: Math.max(bottomInset + 10, 18),
              paddingRight: Math.max(rightInset, 18),
              boxShadow:
                Platform.OS === 'ios'
                  ? '-8px 0 28px rgba(0, 0, 0, 0.42)'
                  : undefined,
            },
            drawerStyle,
          ]}
        >
          <View style={styles.drawerHeader}>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={styles.drawerTitle}
            >
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={resolvedCloseLabel}
              onPress={() => {
                tapLight()
                closeWithAnimation()
              }}
              style={({ pressed }) => [
                styles.drawerCloseBtn,
                { opacity: pressed ? 0.72 : 1 },
              ]}
            >
              <Close size={17} color={cinemaPalette.muted} />
            </Pressable>
          </View>
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  )
}

const styles = StyleSheet.create({
  sheetSurface: {
    width: '100%',
    alignSelf: 'center',
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  dragZone: {
    paddingTop: 10,
    paddingHorizontal: 20,
    paddingBottom: 6,
    gap: 10,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 999,
    alignSelf: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 2,
  },
  headerTitle: {
    flex: 1,
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contentWrap: {
    flexShrink: 1,
  },
  sideDrawer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 20, 29, 0.94)',
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    paddingLeft: 18,
    gap: 12,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  drawerTitle: {
    flex: 1,
    color: cinemaPalette.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  drawerCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
})
