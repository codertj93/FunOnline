/**
 * 「我的收藏」画册封面轮播组件（src/features/library/FavoriteCarousel.tsx）
 *
 * 性能与交互设计约束：
 * 1. 仅展示用户最近收藏的最多 5 帧封面（图片→文章→音乐去重），控制显存与解码开销；
 * 2. 使用原生水平分页 ScrollView 支持手动 1:1 滑动浏览，并在 UI 线程驱动页码胶囊伸缩指示器；
 * 3. 自动轮播严格受四重守卫：多于 1 帧 + 页面聚焦 + 应用前台 + 非手动拖拽 + 未开启「减少动态效果」，
 *    离开页面或手指按下立即停表，零后台耗电、绝不抢手势；
 * 4. 矮屏/横屏或大字号下通过 compact 模式自动折叠为 ~56pt 紧凑单行收藏条，保留标题、总数与进入入口（PV02）；
 * 5. 首帧及旋转瞬态始终渲染静态或兜底封面，避免 cardWidth 尚为 0 时出现黑框闪屏（PV02）。
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react'
import {
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { usePathname } from 'expo-router'
import { LinearGradient } from 'expo-linear-gradient'
import Animated, {
  interpolateColor,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated'
import type { MediaSource } from '@/ui'
import { ChevronRight } from '@/ui/icons'
import { RemoteImage } from '@/ui/RemoteImage'
import { radii, useTheme } from '@/ui/theme'

export type CarouselSlide = {
  key: string
  title: string
  badge: string
  src: MediaSource
}

const AUTO_INTERVAL_MS = 4500

function CarouselDot({
  index,
  progress,
}: {
  index: number
  progress: SharedValue<number>
}) {
  const animStyle = useAnimatedStyle(() => {
    const focus = Math.max(0, Math.min(1, 1 - Math.abs(progress.get() - index)))
    return {
      width: 6 + focus * 14,
      backgroundColor: interpolateColor(
        focus,
        [0, 1],
        ['rgba(255,255,255,0.45)', '#FFAB7F'],
      ),
    }
  })

  return <Animated.View style={[{ height: 5, borderRadius: 3 }, animStyle]} />
}

export function FavoriteCarousel({
  slides,
  countLabel,
  titleLabel,
  compact = false,
  onOpen,
}: {
  slides: CarouselSlide[]
  countLabel: string
  titleLabel: string
  compact?: boolean
  onOpen: () => void
}) {
  const { colors, isDark, styles: s } = useTheme()
  const pathname = usePathname()
  const isFocused = pathname === '/library'
  const reduced = useReducedMotion()
  const [cardWidth, setCardWidth] = useState(0)
  const [active, setActive] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [foreground, setForeground] = useState(
    () => AppState.currentState === 'active',
  )
  const scrollRef = useRef<ComponentRef<typeof Animated.ScrollView>>(null)
  const widthSV = useSharedValue(0)
  const progress = useSharedValue(0)
  const activeRef = useRef(0)
  const count = slides.length
  const safeActive = count > 0 ? active % count : 0

  useEffect(() => {
    activeRef.current = safeActive
  }, [safeActive])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      setForeground(next === 'active')
    })
    return () => sub.remove()
  }, [])

  // 仅当非折叠态、页面可见、应用在前台、多于 1 张且用户未拖拽、未开启减少动态效果时自动轮播
  useEffect(() => {
    if (
      compact ||
      count <= 1 ||
      !isFocused ||
      !foreground ||
      dragging ||
      reduced ||
      cardWidth <= 0
    ) {
      return
    }
    const timer = setInterval(() => {
      const next = (activeRef.current + 1) % count
      activeRef.current = next
      setActive(next)
      scrollRef.current?.scrollTo({
        x: next * cardWidth,
        y: 0,
        animated: true,
      })
    }, AUTO_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [compact, count, isFocused, foreground, dragging, reduced, cardWidth])

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const w = Math.round(e.nativeEvent.layout.width)
      if (w > 0 && w !== cardWidth) {
        setCardWidth(w)
        widthSV.set(w)
        const target = activeRef.current % Math.max(1, count)
        scrollRef.current?.scrollTo({ x: target * w, y: 0, animated: false })
        progress.set(target)
      }
    },
    [cardWidth, count, widthSV, progress],
  )

  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      const w = widthSV.get()
      if (w > 0 && count > 1) {
        const raw = e.contentOffset.x / w
        progress.set(Math.max(0, Math.min(count - 1, raw)))
      }
    },
  })

  const settle = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const w = widthSV.get()
      setDragging(false)
      if (w <= 0 || count <= 1) return
      const next = Math.max(
        0,
        Math.min(count - 1, Math.round(e.nativeEvent.contentOffset.x / w)),
      )
      activeRef.current = next
      setActive(next)
    },
    [count, widthSV],
  )

  const currentSlide = slides[safeActive] ?? slides[0]
  const coverKind = (slide: CarouselSlide) =>
    slide.key.startsWith('t:')
      ? 'music'
      : slide.key.startsWith('a:')
        ? 'article'
        : 'photo'

  // 矮屏/横屏或大字号折叠为 ~56pt 紧凑单行收藏条，确保下方足迹分段与列表充裕可视（PV02）
  if (compact) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${titleLabel}，${countLabel}`}
        onPress={onOpen}
        style={({ pressed }) => ({
          minHeight: 56,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: radii.card,
          borderCurve: 'continuous',
          backgroundColor: colors.white,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.line,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          opacity: pressed ? 0.78 : 1,
        })}
      >
        {currentSlide ? (
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: radii.thumb,
              borderCurve: 'continuous',
              overflow: 'hidden',
              backgroundColor: colors.tint,
            }}
          >
            <RemoteImage
              src={currentSlide.src}
              kind={coverKind(currentSlide)}
              compact
              showSkeleton={false}
              transition={typeof currentSlide.src === 'number' ? 0 : 120}
              recyclingKey={currentSlide.key}
              style={StyleSheet.absoluteFill}
            />
          </View>
        ) : null}
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={s.label}>
            {titleLabel}
          </Text>
          <Text numberOfLines={1} style={s.caption}>
            {countLabel}
          </Text>
        </View>
        <ChevronRight color={colors.muted} size={18} />
      </Pressable>
    )
  }

  return (
    <View
      style={{
        marginBottom: 4,
        shadowOpacity: isDark ? 0.34 : 0.16,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 8 },
      }}
    >
      {[4, 2].map((n) => (
        <View
          key={n}
          style={{
            position: 'absolute',
            left: n,
            right: n,
            bottom: -n,
            height: 24,
            borderBottomRightRadius: radii.card - 2,
            borderBottomWidth: 1,
            borderColor: isDark ? '#4B3E33' : '#96765A',
            backgroundColor: isDark ? '#23272F' : '#FFF9ED',
          }}
        />
      ))}

      <View
        onLayout={handleLayout}
        style={{
          height: 162,
          overflow: 'hidden',
          borderTopLeftRadius: 6,
          borderBottomLeftRadius: 6,
          borderTopRightRadius: radii.card,
          borderBottomRightRadius: radii.card,
          borderCurve: 'continuous',
          backgroundColor: colors.tint,
        }}
      >
        {/* 单张（含空收藏兜底）或首帧/旋转测量前直接平铺封面，彻底避免 cardWidth===0 瞬间发黑（PV02） */}
        {count <= 1 || cardWidth <= 0 ? (
          currentSlide ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${titleLabel}，${currentSlide.title}`}
              onPress={onOpen}
              style={StyleSheet.absoluteFill}
            >
              <RemoteImage
                src={currentSlide.src}
                kind={coverKind(currentSlide)}
                dark
                showSkeleton={false}
                transition={typeof currentSlide.src === 'number' ? 0 : 140}
                recyclingKey={currentSlide.key}
                style={StyleSheet.absoluteFill}
              />
            </Pressable>
          ) : null
        ) : (
          <Animated.ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            bounces={false}
            overScrollMode="never"
            directionalLockEnabled
            nestedScrollEnabled
            scrollEnabled={count > 1}
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={onScroll}
            onScrollBeginDrag={() => setDragging(true)}
            onScrollEndDrag={(e) => {
              if (Math.abs(e.nativeEvent.velocity?.x ?? 0) < 0.08) {
                settle(e)
              }
            }}
            onMomentumScrollEnd={settle}
            style={StyleSheet.absoluteFill}
          >
            {slides.map((slide) => (
              <Pressable
                key={slide.key}
                accessibilityRole="button"
                accessibilityLabel={`${titleLabel}，${slide.title}`}
                onPress={onOpen}
                style={{ width: cardWidth, height: 162 }}
              >
                <RemoteImage
                  src={slide.src}
                  kind={coverKind(slide)}
                  dark
                  transition={typeof slide.src === 'number' ? 0 : 140}
                  recyclingKey={slide.key}
                  style={StyleSheet.absoluteFill}
                />
              </Pressable>
            ))}
          </Animated.ScrollView>
        )}

        {/* 固定书脊高光、暗角与收藏标题浮层，不随背景轮播晃动 */}
        <LinearGradient
          pointerEvents="none"
          colors={['#1B0A0114', '#1B0A01C8']}
          style={[
            StyleSheet.absoluteFill,
            { padding: 14, justifyContent: 'space-between' },
          ]}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingLeft: 12,
            }}
          >
            {currentSlide && count > 1 ? (
              <View
                style={{
                  backgroundColor: 'rgba(20, 14, 10, 0.56)',
                  borderRadius: 999,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  maxWidth: '75%',
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{ color: 'rgba(255,255,255,0.92)', fontSize: 11, fontWeight: '600' }}
                >
                  {currentSlide.badge} · {currentSlide.title}
                </Text>
              </View>
            ) : (
              <View />
            )}
            <View
              style={{
                backgroundColor: '#23170D6B',
                borderRadius: 18,
                padding: 7,
              }}
            >
              <ChevronRight color="white" size={20} />
            </View>
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              paddingLeft: 12,
              paddingBottom: 4,
              gap: 12,
            }}
          >
            <View style={{ gap: 5, flex: 1 }}>
              <Text
                style={{
                  color: 'white',
                  fontSize: 10,
                  fontWeight: '700',
                  letterSpacing: 1.6,
                }}
              >
                {countLabel}
              </Text>
              <Text
                style={{
                  fontFamily: Platform.OS === 'ios' ? 'Songti SC' : 'serif',
                  color: 'white',
                  fontSize: 28,
                  fontWeight: '700',
                }}
              >
                {titleLabel}
              </Text>
            </View>
            {count > 1 ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingBottom: 6,
                }}
              >
                {slides.map((slide, idx) => (
                  <CarouselDot key={slide.key} index={idx} progress={progress} />
                ))}
              </View>
            ) : null}
          </View>
        </LinearGradient>

        <LinearGradient
          pointerEvents="none"
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          colors={[
            '#FFFFFF55',
            '#00000030',
            '#FFFFFF44',
            '#00000055',
            '#FFFFFF00',
          ]}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: 17,
          }}
        />
      </View>
    </View>
  )
}
