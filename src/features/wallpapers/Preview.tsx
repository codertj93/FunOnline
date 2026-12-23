/**
 * 壁纸全屏沉浸预览页（W3 · 08–11）
 *
 * 手势与交互架构（UI 线程 60/120fps）：
 * - 使用 RNGH + Reanimated 4 驱动双指缩放（1×–4×）、双击放大复原（1×↔2×）、缩放平移边界限制、
 *   以及 1× 状态下避让左缘 24pt 系统返回区的左右滑动换图；
 * - 单击显隐顶/底悬浮暗色玻璃控制条，与双击严格互斥；
 * - 保存原图采用自定义底部权限弹框（拒绝时引导去设置）与全局 Toast 回执，收藏与保存互不阻塞。
 */
import { usePane } from '@/ui/Window'
import { project } from '@/ui/adaptive'
import { useLayoutEffect, useState, useRef, useCallback } from 'react'
import {
  Linking,
  View,
  Text,
  StyleSheet,
} from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import {
  ChevronLeft,
  ChevronRight,
  Close,
  Fit,
  Maximize,
  ZoomIn,
  ZoomOut,
  Download,
} from '@/ui/icons'
import { art, photos } from '@/data/catalog'
import { save } from '@/platform/save'
import { s, c, Icon, Button } from '@/ui'
import { LiquidSurface } from '@/ui/Glass'
import { tapLight } from '@/ui/haptics'
import { dialog, toast } from '@/ui/Overlay'
import { w } from '@/ui/words'
import { Like, Gone, back } from '../library/shared'

const SPRING = {
  duration: 300,
  dampingRatio: 0.9,
  reduceMotion: ReduceMotion.System,
}

export default function Preview() {
  const { id, ids } = useLocalSearchParams<{ id: string; ids?: string }>()
  const list = [
    ...new Set(
      (typeof ids === 'string' ? ids : (id ?? '')).split(',').slice(0, 50),
    ),
  ].flatMap((key) => photos.filter((x) => x.id === key))

  const [index, setIndex] = useState(() => list.findIndex((x) => x.id === id))
  const [shown, setShown] = useState(true)
  const [fit, setFit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const { width, height, frame, split } = usePane(true)
  const insets = useSafeAreaInsets()
  const saving = useRef(false)
  const item = list[index]

  const scale = useSharedValue(1)
  const savedScale = useSharedValue(1)
  const tx = useSharedValue(0)
  const ty = useSharedValue(0)
  const savedTx = useSharedValue(0)
  const savedTy = useSharedValue(0)

  // 视口切换时更新手势基准，避免旧边界把图片推到屏外。
  const viewport = useRef({width, height})
  useLayoutEffect(() => {
    const old = viewport.current
    if (old.width === width && old.height === height) return
    viewport.current = {width, height}
    const zoom = Math.max(1, Math.min(4, savedScale.get()))
    const x = project(tx.get(), old.width, width, zoom)
    const y = project(ty.get(), old.height, height, zoom)
    scale.set(zoom)
    tx.set(x)
    ty.set(y)
    savedTx.set(x)
    savedTy.set(y)
  }, [width, height, tx, ty, scale, savedTx, savedTy, savedScale])

  /** 重置缩放和平移，换图或切换适配模式时调用避免残留位移 */
  const resetTransform = useCallback(
    (animate = false) => {
      if (animate) {
        scale.set(withSpring(1, SPRING))
        tx.set(withSpring(0, SPRING))
        ty.set(withSpring(0, SPRING))
      } else {
        scale.set(1)
        tx.set(0)
        ty.set(0)
      }
      savedScale.set(1)
      savedTx.set(0)
      savedTy.set(0)
      setZoomed(false)
    },
    [scale, tx, ty, savedScale, savedTx, savedTy],
  )

  const listCount = list.length
  const change = useCallback(
    (nextIndex: number) => {
      if (!busy && nextIndex >= 0 && nextIndex < listCount) {
        tapLight()
        resetTransform(false)
        setIndex(nextIndex)
      }
    },
    [busy, listCount, resetTransform],
  )

  const toggleZoom = useCallback(() => {
    tapLight()
    const next = !zoomed
    scale.set(withSpring(next ? 2 : 1, SPRING))
    tx.set(withSpring(0, SPRING))
    ty.set(withSpring(0, SPRING))
    savedScale.set(next ? 2 : 1)
    savedTx.set(0)
    savedTy.set(0)
    setZoomed(next)
  }, [zoomed, scale, tx, ty, savedScale, savedTx, savedTy])

  const toggleChrome = useCallback(() => {
    setShown((v) => !v)
  }, [])

  const pinch = Gesture.Pinch()
    .onStart(() => {
      savedScale.set(scale.get())
    })
    .onUpdate((e) => {
      const next = Math.max(1, Math.min(4, savedScale.get() * e.scale))
      scale.set(next)
      const maxX = (width * (next - 1)) / 2
      const maxY = (height * (next - 1)) / 2
      tx.set(Math.max(-maxX, Math.min(maxX, tx.get())))
      ty.set(Math.max(-maxY, Math.min(maxY, ty.get())))
    })
    .onEnd(() => {
      const current = scale.get()
      if (current < 1.05) {
        scale.set(withSpring(1, SPRING))
        tx.set(withSpring(0, SPRING))
        ty.set(withSpring(0, SPRING))
        savedScale.set(1)
        savedTx.set(0)
        savedTy.set(0)
        scheduleOnRN(setZoomed, false)
      } else {
        savedScale.set(current)
        savedTx.set(tx.get())
        savedTy.set(ty.get())
        scheduleOnRN(setZoomed, true)
      }
    })

  // 在手指落下时排除左缘，等拖动激活后再读坐标会错过系统返回的起点。
  const pan = Gesture.Pan()
    .hitSlop({ left: -24 })
    .onStart(() => {
      savedTx.set(tx.get())
      savedTy.set(ty.get())
    })
    .onUpdate((e) => {
      const sNow = scale.get()
      if (sNow > 1.02) {
        const maxX = (width * (sNow - 1)) / 2
        const maxY = (height * (sNow - 1)) / 2
        tx.set(Math.max(-maxX, Math.min(maxX, savedTx.get() + e.translationX)))
        ty.set(Math.max(-maxY, Math.min(maxY, savedTy.get() + e.translationY)))
      } else if (Math.abs(e.translationX) > Math.abs(e.translationY) * 1.2) {
        const atEdge =
          (index === 0 && e.translationX > 0) ||
          (index === list.length - 1 && e.translationX < 0)
        tx.set(atEdge ? e.translationX * 0.22 : e.translationX * 0.55)
      }
    })
    .onEnd((e, success) => {
      if (!success) {
        tx.set(savedTx.get())
        ty.set(savedTy.get())
        return
      }
      const sNow = scale.get()
      if (sNow > 1.02) {
        savedTx.set(tx.get())
        savedTy.set(ty.get())
        return
      }
      const horizontal =
        Math.abs(e.translationX) > Math.abs(e.translationY) * 1.5
      const enough =
        Math.abs(e.translationX) > width * 0.25 || Math.abs(e.velocityX) > 650
      if (horizontal && enough) {
        const dir = e.translationX < 0 ? 1 : -1
        const next = index + dir
        if (next >= 0 && next < list.length) {
          tx.set(withTiming(0, { duration: 120 }))
          scheduleOnRN(change, next)
          return
        }
      }
      tx.set(withSpring(0, SPRING))
    })

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDuration(250)
    .onEnd((_, success) => {
      if (!success) return
      scheduleOnRN(toggleZoom)
    })

  const singleTap = Gesture.Tap()
    .numberOfTaps(1)
    .onEnd((_, success) => {
      if (!success) return
      scheduleOnRN(toggleChrome)
    })

  const gesture = Gesture.Simultaneous(
    pinch,
    pan,
    Gesture.Exclusive(doubleTap, singleTap),
  )

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.get() },
      { translateY: ty.get() },
      { scale: scale.get() },
    ],
  }))

  if (!item) return <Gone />

  /** 保存原图到系统相册：以系统写入回执为准，权限被拒时弹出自定义底部引导层 */
  async function store() {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    const result = await save(art[item.pic], item.save)
    saving.current = false
    setBusy(false)
    if (result === 'denied') {
      const goSettings = await dialog.confirm({
        title: w.denied,
        message: w.deniedMessage,
        confirmLabel: w.settings,
        cancelLabel: w.cancel,
      })
      if (goSettings) void Linking.openSettings()
      return
    }
    toast.show({
      title: w[result],
      tone:
        result === 'saved'
          ? 'success'
          : result === 'saveError'
            ? 'error'
            : 'info',
    })
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.dark, overflow: 'hidden' }}>
      <StatusBar style="light" />
      {split ? <Image
        source={art[item.pic]} accessible={false} contentFit="contain"
        style={split.axis === 'vertical'
          ? {position: 'absolute', left: 0, width: split.before, height: '100%'}
          : {position: 'absolute', top: 0, height: split.before, width: '100%'}}
      /> : null}
      <View style={[frame, {flex: 1, overflow: 'hidden'}]}>
      <GestureDetector gesture={gesture}>
        <Animated.View style={[StyleSheet.absoluteFill, animatedStyle]}>
          <Image
            source={art[item.pic]}
            recyclingKey={item.id}
            accessibilityLabel={item.title}
            contentFit={fit ? 'contain' : 'cover'}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      </GestureDetector>
      {shown && (
        <View
          pointerEvents="box-none"
          style={[
            StyleSheet.absoluteFill,
            { zIndex: 10, elevation: 10, justifyContent: 'space-between' },
          ]}
        >
          <LinearGradient
            colors={['rgba(8, 22, 17, 0.84)', 'transparent']}
            style={[
              s.spread,
              {
                paddingTop: insets.top + 8,
                paddingLeft: 14 + insets.left,
                paddingRight: 14 + insets.right,
                paddingBottom: height < 480 ? 0 : 28,
              },
            ]}
          >
            <Icon
              icon={Close}
              surface
              dark
              label={w.back}
              color={c.white}
              onPress={back}
            />
            <LiquidSurface
              dark
              glassStyle="regular"
              style={{
                paddingHorizontal: 14,
                paddingVertical: 6,
                borderRadius: 999,
              }}
            >
              <Text style={[s.note, { color: c.white, fontWeight: '600' }]}>
                {index + 1} / {list.length}
              </Text>
            </LiquidSurface>
            <View style={[s.row, { gap: 4 }]}>
              <Icon
                icon={zoomed ? ZoomOut : ZoomIn}
                surface
                dark
                label={zoomed ? w.reduceZoom : w.zoom}
                color={c.white}
                onPress={toggleZoom}
              />
              <Icon
                icon={fit ? Maximize : Fit}
                surface
                dark
                label={fit ? w.fill : w.fit}
                color={c.white}
                onPress={() => {
                  setFit((v) => !v)
                  resetTransform(false)
                }}
              />
            </View>
          </LinearGradient>
          <LinearGradient
            colors={['transparent', 'rgba(8, 22, 17, 0.94)']}
            style={{
              paddingLeft: 18 + insets.left,
              paddingRight: 18 + insets.right,
              paddingTop: height < 480 ? 4 : 48,
              paddingBottom: insets.bottom + 18,
              gap: 14,
            }}
          >
            <View style={s.spread}>
              <Icon
                icon={ChevronLeft}
                color={c.white}
                surface
                dark
                disabled={busy || !index}
                label={w.prev}
                onPress={() => change(index - 1)}
              />
              <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={[s.title, { color: c.white, textAlign: 'center' }]}
                >
                  {item.title}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[s.caption, { color: 'rgba(255,255,255,0.72)' }]}
                >
                  {item.tags.slice(0, 3).join(' · ')}
                </Text>
              </View>
              <Icon
                icon={ChevronRight}
                color={c.white}
                surface
                dark
                disabled={busy || index === list.length - 1}
                label={w.next}
                onPress={() => change(index + 1)}
              />
            </View>
            <View style={[s.row, { gap: 12 }]}>
              <Like key={item.id} kind="photos" id={item.id} dark />
              <View style={{ flex: 1 }}>
                <Button
                  icon={Download}
                  loading={busy}
                  label={busy ? w.saving : w.save}
                  disabled={busy}
                  onPress={() => void store()}
                />
              </View>
            </View>
          </LinearGradient>
        </View>
      )}
      </View>
    </View>
  )
}
