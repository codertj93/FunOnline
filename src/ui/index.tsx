/**
 * FunOnline（随身画报）核心设计令牌与基础组件库
 *
 * 视觉体系：
 * - 纸白底色（#F6F4EE）营造美术馆实体画报的温润触感，拒绝刺眼纯白与廉价模板卡片；
 * - 深松绿（#115643）承担品牌主操作与选中态，青柠（#D8FA76）仅在关键灵感时刻克制点睛；
 * - 所有交互原语满足 iOS ≥44pt / Android ≥48dp 触控热区、动态字体放大与读屏无障碍规范。
 */
import { usePane } from '@/ui/Window'
import { useEffect, useRef, type ReactNode } from 'react'
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import { useScrollToTop } from 'expo-router'
import { ChevronLeft, type AppIcon } from '@/ui/icons'
import type { ScrollAnchor } from './Feed'
import { LiquidSurface, useFloatingClearance } from './Glass'
import { tapLight } from './haptics'
import { EditorialLoader, SlidingSegments, SpringPressable } from './Motion'
import { w } from './words'

/** 全局语义颜色令牌：与 App Icon 方案 D「双生圆」保持同源色彩体系 */
export const c = {
  paper: '#F6F4EE',
  white: '#FFFFFF',
  tint: '#ECEAE1',
  ink: '#13221D',
  muted: '#5D6C66',
  line: '#E2E0D7',
  green: '#115643',
  dark: '#0C211B',
  darkSurface: '#15332A',
  lime: '#D8FA76',
  red: '#C24224',
  soft: '#E3EFEA',
}

/** 公共排版与布局样式表（时间与计数均采用等宽数字 tabular-nums 防止跳动） */
export const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  spread: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  eyebrow: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: c.green,
  },
  heading: {
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: c.ink,
  },
  feature: {
    fontFamily: Platform.select({ ios: 'Songti SC', android: 'serif' }),
    fontSize: 27,
    lineHeight: 36,
    fontWeight: '700',
    color: c.ink,
  },
  caption: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '400',
    color: c.muted,
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontSize: 23,
    lineHeight: 31,
    fontWeight: '600',
    color: c.ink,
    letterSpacing: -0.4,
  },
  section: {
    fontSize: 20,
    lineHeight: 27,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: c.ink,
  },
  body: { fontSize: 16, lineHeight: 25, color: c.ink },
  label: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: c.ink },
  note: {
    fontSize: 14,
    lineHeight: 21,
    color: c.muted,
    fontVariant: ['tabular-nums'],
  },
  tag: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    letterSpacing: 0.4,
    color: c.green,
  },
  rule: {
    borderBottomColor: c.line,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    fontSize: 16,
    color: c.ink,
    backgroundColor: c.white,
    borderColor: c.line,
    borderWidth: 1,
    borderRadius: 14,
    borderCurve: 'continuous',
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
})

/**
 * 一级页固定导航由安全区容器托管。左右等宽保留标题中轴，短横屏优先给内容让位。
 * @param props 标题、右侧快捷操作及可选的分段导航。
 */
export function HomeBar({ title, action, children }: {
  title: string
  action: ReactNode
  children?: ReactNode
}) {
  const { usable, height, fontScale } = usePane()
  const compact = height < 480 && usable >= 540 && fontScale <= 1.25
  return (
    <View style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line, backgroundColor: c.paper }}>
      <View style={{
        alignSelf: 'center', width: '100%', maxWidth: 780,
        paddingHorizontal: usable < 360 ? 10 : 14,
        paddingVertical: 4,
      }}>
        <View style={[s.row, { minHeight: 48 }]}>
          {!compact && <View style={{ width: 48 }} />}
          <Text accessibilityRole="header" numberOfLines={1}
            style={[s.section, { flex: 1, textAlign: compact ? 'left' : 'center' }]}>
            {title}
          </Text>
          {compact && children ? <View style={{ maxWidth: '70%' }}>{children}</View> : null}
          {action}
        </View>
        {!compact && children ? (
          <View style={{ alignItems: 'center', paddingTop: 4, paddingBottom: 6 }}>{children}</View>
        ) : null}
      </View>
    </View>
  )
}

/**
 * 标准短页面容器（Page）
 * 适用于详情页、设置页、播放器等有限内容场景；长内容流请使用虚拟化组件 Feed。
 */
export function Page({
  navigation,
  children,
  refresh,
  loading = false,
  dark = false,
  bottom = false,
  anchor,
}: {
  navigation?: ReactNode
  children: ReactNode
  refresh?: () => void
  loading?: boolean
  dark?: boolean
  bottom?: boolean
  anchor?: ScrollAnchor
}) {
  const ref = useRef<ScrollViewInstance>(null)
  const anchorKey = anchor?.key
  const getAnchor = anchor?.get
  useScrollToTop(ref)
  useEffect(() => {
    if (anchorKey === undefined || !getAnchor) return
    const y = getAnchor(anchorKey)
    if (y > 0) ref.current?.scrollTo({ y, animated: false })
  }, [anchorKey, getAnchor])
  const { usable: width, frame } = usePane(bottom)
  const floatingBottom = useFloatingClearance(true)
  return (
    <SafeAreaView
      edges={
        bottom ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']
      }
      style={[frame, { flex: 1, backgroundColor: dark ? c.dark : c.paper }]}
    >
      {navigation}
      <ScrollView
        ref={ref}
        onScroll={
          anchor
            ? (event) => {
                anchor.set(
                  anchor.key,
                  Math.max(0, event.nativeEvent.contentOffset.y),
                )
              }
            : undefined
        }
        scrollEventThrottle={80}
        scrollIndicatorInsets={{ bottom: bottom ? 0 : floatingBottom }}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        refreshControl={
          refresh ? (
            <RefreshControl
              refreshing={loading}
              onRefresh={refresh}
              tintColor={dark ? c.lime : c.green}
              colors={[c.green]}
            />
          ) : undefined
        }
        contentContainerStyle={{
          paddingHorizontal: width < 360 ? 16 : width >= 600 ? 24 : 20,
          paddingTop: 10,
          paddingBottom: bottom ? 40 : floatingBottom,
          maxWidth: 780,
          width: '100%',
          alignSelf: 'center',
          gap: 18,
        }}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  )
}

type Action = {
  onPress: () => void
  disabled?: boolean
  label: string
  selected?: boolean
}

/**
 * 列表行/基础可点击容器（Tap）
 * 遵循移动交互规范：整行列表按压采用轻柔和暗化反馈而非整行缩放，避免视觉挤压。
 */
export function Tap({
  onPress,
  disabled,
  label,
  selected,
  style,
  children,
}: Action & { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      pressRetentionOffset={{ top: 10, bottom: 10, left: 10, right: 10 }}
      style={({ pressed }) => [
        style,
        { opacity: disabled ? 0.42 : pressed ? 0.7 : 1 },
      ]}
    >
      {children}
    </Pressable>
  )
}

/**
 * 统一 48×48 触控图标按钮（Icon）
 * 支持可选柔和底衬（surface）用于页面顶栏操作入口，内置 UI 线程弹簧微缩与轻触感。
 */
export function Icon({
  icon: Glyph,
  color = c.ink,
  solid = false,
  size = 22,
  surface = false,
  dark = false,
  ...props
}: Action & {
  icon: AppIcon
  color?: string
  solid?: boolean
  size?: number
  surface?: boolean
  dark?: boolean
}) {
  return (
    <SpringPressable
      {...props}
      haptic
      scaleTo={0.92}
      animateOpacity={!surface}
      style={{
        width: 48,
        height: 48,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {surface ? (
        <LiquidSurface
          isInteractive
          dark={dark}
          glassStyle="regular"
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: dark
              ? '0 4px 14px rgba(0, 0, 0, 0.22)'
              : '0 2px 8px rgba(19, 34, 29, 0.07)',
          }}
        >
          <Glyph size={size} strokeWidth={1.85} color={color} active={solid} />
        </LiquidSurface>
      ) : (
        <Glyph size={size} strokeWidth={1.85} color={color} active={solid} />
      )}
    </SpringPressable>
  )
}

/**
 * 主/次操作按钮（Button）
 * 支持主松绿实心、柔和浅底（soft）、纯文字（plain）与高危（danger）风格，
 * 内置自定义 EditorialLoader 等待态与弹簧按压物理。
 */
export function Button({
  plain = false,
  soft = false,
  danger = false,
  loading = false,
  icon: Glyph,
  ...props
}: Action & {
  plain?: boolean
  soft?: boolean
  danger?: boolean
  loading?: boolean
  icon?: AppIcon
}) {
  const bg = plain
    ? 'transparent'
    : danger
      ? c.red
      : soft
        ? c.tint
        : c.green
  const fg = plain ? (danger ? c.red : c.green) : soft ? c.ink : c.white

  return (
    <SpringPressable
      {...props}
      disabled={props.disabled || loading}
      haptic
      scaleTo={0.975}
      style={{
        flexDirection: 'row',
        gap: 8,
        minHeight: 52,
        backgroundColor: bg,
        paddingHorizontal: 18,
        borderRadius: 14,
        borderCurve: 'continuous',
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      {loading ? (
        <EditorialLoader
          size={18}
          color={fg}
          trackColor={
            plain || soft
              ? 'rgba(17, 86, 67, 0.18)'
              : 'rgba(255, 255, 255, 0.25)'
          }
        />
      ) : Glyph ? (
        <Glyph size={20} color={fg} />
      ) : null}
      <Text style={[s.label, { flexShrink: 1, color: fg }]}>{props.label}</Text>
    </SpringPressable>
  )
}

/**
 * 页面标题栏（Head）
 * 详情页根据返回操作预留左侧热区，一级页使用独立固定导航。
 */
export function Head({
  title,
  back,
  children,
  dark = false,
}: {
  title: string
  back?: () => void
  children?: ReactNode
  dark?: boolean
}) {
  const color = dark ? c.white : c.ink
  return (
    <View style={{ gap: 2 }}>
      <View
        style={[
          s.spread,
          {
            minHeight: 48,
            marginLeft: back ? -10 : 0,
            marginRight: children ? -6 : 0,
          },
        ]}
      >
        {back && (
          <Icon
            icon={ChevronLeft}
            color={color}
            label={w.back}
            surface
            dark={dark}
            onPress={back}
          />
        )}
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[back ? s.section : s.heading, { color, flex: 1 }]}
        >
          {title}
        </Text>
        {children}
      </View>
    </View>
  )
}

/** 轻量胶囊标签（Badge）：用于分类标记、频道徽章与曲风提示 */
export function Badge({
  text,
  tone = 'soft',
  selectable = false,
}: {
  text: string
  tone?: 'soft' | 'dark' | 'lime'
  selectable?: boolean
}) {
  const bg =
    tone === 'dark'
      ? 'rgba(12, 33, 27, 0.72)'
      : tone === 'lime'
        ? c.lime
        : c.soft
  const fg =
    tone === 'dark' ? c.white : tone === 'lime' ? c.dark : c.green
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 999,
        backgroundColor: bg,
      }}
    >
      <Text selectable={selectable} style={[s.tag, { color: fg, letterSpacing: 0.3 }]}>
        {text}
      </Text>
    </View>
  )
}

/** 精制分组容器卡片（Card）：仅在需要明确信息边界的聚合模块中克制使用 */
export function Card({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  return (
    <View
      style={[
        {
          backgroundColor: c.white,
          borderRadius: 18,
          borderCurve: 'continuous',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: c.line,
          boxShadow: '0 2px 10px rgba(19, 34, 29, 0.04)',
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}

/** 平滑滑动分段栏（Segments）：委托给 UI 线程驱动的 SlidingSegments */
export function Segments({
  items,
  active,
  select,
  dark = false,
}: {
  items: string[]
  active: number
  select: (n: number) => void
  dark?: boolean
}) {
  return (
    <SlidingSegments
      items={items}
      active={active}
      select={select}
      dark={dark}
    />
  )
}

/**
 * 统一作品图像容器（Picture）
 * 结合 expo-image 内存回收键（recyclingKey）与平滑淡入过渡，
 * 固定宽高比防止长列表滚动时高度跳动。
 */
export function Picture({
  src,
  ratio = 1,
  radius = 12,
  focusY = 50,
  priority = 'normal',
}: {
  src: number
  ratio?: number
  radius?: number
  focusY?: number
  priority?: 'normal' | 'high'
}) {
  return (
    <Image
      source={src}
      recyclingKey={String(src)}
      priority={priority}
      contentPosition={{ top: `${focusY}%`, left: '50%' }}
      cachePolicy="memory"
      transition={180}
      accessible={false}
      contentFit="cover"
      style={{
        width: '100%',
        aspectRatio: ratio,
        borderRadius: radius,
        borderCurve: 'continuous',
        backgroundColor: c.tint,
      }}
    />
  )
}

/** 响应式双列/三列网格（Grid）：360px 以下双列，600px 以上自动升级为三列 */
export function Grid({
  children,
  compact = false,
}: {
  children: ReactNode[]
  compact?: boolean
}) {
  const { usable: width } = usePane()
  const columns = width >= 600 || (compact && width >= 360) ? 3 : 2
  return (
    <View style={{ gap: 14 }}>
      {Array.from(
        { length: Math.ceil(children.length / columns) },
        (_, row) => (
          <View key={row} style={[s.row, { alignItems: 'flex-start', gap: 12 }]}>
            {Array.from({ length: columns }, (_, i) => (
              <View key={i} style={{ flex: 1 }}>
                {children[row * columns + i]}
              </View>
            ))}
          </View>
        ),
      )}
    </View>
  )
}

/** 画报风格空状态占位（Empty）：留白克制、语义清晰并提供明确下一步操作 */
export function Empty({
  title,
  body,
  icon: Glyph,
  action,
}: {
  title: string
  body?: string
  icon?: AppIcon
  action?: ReactNode
}) {
  return (
    <View
      style={{
        paddingVertical: 56,
        paddingHorizontal: 20,
        gap: 12,
        alignItems: 'center',
      }}
    >
      {Glyph ? (
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: 18,
            borderCurve: 'continuous',
            backgroundColor: c.soft,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 4,
          }}
        >
          <Glyph size={26} color={c.green} />
        </View>
      ) : null}
      <Text style={[s.section, { textAlign: 'center' }]}>{title}</Text>
      {body ? (
        <Text style={[s.note, { textAlign: 'center', maxWidth: 280 }]}>
          {body}
        </Text>
      ) : null}
      {action ? (
        <View style={{ marginTop: 6, minWidth: 160 }}>{action}</View>
      ) : null}
    </View>
  )
}

/** 通用轻提示辅助导出，便于组件层统一调用 */
export { tapLight }
