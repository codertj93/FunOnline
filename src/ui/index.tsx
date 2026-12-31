/**
 * FunOnline（随身画报）核心设计令牌与基础组件库入口（src/ui/index.tsx）
 *
 * 视觉体系：
 * - 支持「浅色（纸白 #FCFAF5 + 深陶橙 #AC3917）/ 深色（墨岩 #121417 + 亮杏橙 #FF9965）/ 跟随系统」三态主题；
 * - 所有核心容器与交互原语（HomeBar / Page / Button / Icon / Card / Badge / Empty / Segments / Controls）
 *   自动订阅全局主题，满足 iOS ≥44pt / Android ≥48dp 触控热区、动态字体放大与读屏无障碍规范。
 */
import { usePane } from '@/ui/Window'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Keyboard,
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useScrollToTop } from 'expo-router'
import { ChevronLeft, type AppIcon } from '@/ui/icons'
import { LiquidSurface, useFloatingClearance } from './Glass'
import { tapLight } from './haptics'
import { type SharedValue } from 'react-native-reanimated'
import { EditorialLoader, SlidingSegments, SpringPressable } from './Motion'
import { type MediaPlaceholderKind } from './Placeholder'
import { RemoteImage, type MediaSource } from './RemoteImage'
import {
  buildTypography,
  cinemaPalette,
  lightPalette,
  pageGutter,
  radii,
  useTheme,
  useThemeMode,
  setThemeMode,
  type ThemeMode,
} from './theme'
import { w } from './words'

/** 静态浅色默认色板（供深色固定页如封面/播放器或无 Hook 静态样式兼容使用） */
export const c = lightPalette

/** 静态浅色默认排版样式表（页面内请优先使用 useTheme().styles 以自动响应深浅主题） */
export const s = buildTypography(lightPalette)

/**
 * 同步安全区根容器（SafeScreen）
 * 直接读取已缓存的 useSafeAreaInsets() 应用内边距，根治 Android Edge-to-Edge 懒挂载标签首帧状态栏重叠。
 */
export function SafeScreen({
  children,
  bottom = false,
  dark = false,
  style,
}: {
  children: ReactNode
  bottom?: boolean
  dark?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const { colors } = useTheme()
  const { frame } = usePane(bottom)
  const insets = useSafeAreaInsets()
  return (
    <View
      style={[
        frame,
        {
          flex: 1,
          backgroundColor: dark ? colors.dark : colors.paper,
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
          paddingBottom: bottom ? insets.bottom : 0,
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}

/**
 * 一级页固定导航由安全区容器托管。左右等宽保留标题中轴，短横屏优先给内容让位。
 * @param props 标题、右侧快捷操作及可选的分段导航。
 */
export function HomeBar({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children?: ReactNode
}) {
  const { colors, styles } = useTheme()
  const { usable, height, fontScale } = usePane()
  const compact = height < 480 && usable >= 540 && fontScale <= 1.25
  return (
    <View
      style={{
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: colors.line,
        backgroundColor: colors.paper,
      }}
    >
      <View
        style={{
          alignSelf: 'center',
          width: '100%',
          maxWidth: 780,
          paddingHorizontal: pageGutter(usable),
          paddingVertical: 4,
        }}
      >
        <View style={[styles.row, { minHeight: 48 }]}>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={[
              styles.section,
              {
                flex: 1,
                textAlign: 'left',
                fontSize: compact ? 22 : 28,
                lineHeight: 36,
              },
            ]}
          >
            {title}
          </Text>
          {compact && children ? (
            <View style={{ maxWidth: '70%' }}>{children}</View>
          ) : null}
          {action ? <View style={{ marginRight: -6 }}>{action}</View> : null}
        </View>
        {!compact && children ? (
          <View style={{ paddingTop: 2, marginHorizontal: -12 }}>{children}</View>
        ) : null}
      </View>
    </View>
  )
}

/**
 * 标准短页面容器（Page）
 * 适用于详情页、设置页、随笔编辑等有限内容场景；长内容流请使用虚拟化组件 Feed。
 */
export function Page({
  navigation,
  children,
  refresh,
  loading = false,
  dark = false,
  bottom = false,
}: {
  navigation?: ReactNode
  children: ReactNode
  refresh?: () => void
  loading?: boolean
  dark?: boolean
  bottom?: boolean
}) {
  const { colors } = useTheme()
  const ref = useRef<ScrollViewInstance>(null)
  useScrollToTop(ref)
  const { usable: width, frame } = usePane(bottom)
  const floatingBottom = useFloatingClearance(true)
  // Android Edge-to-Edge 下 ScrollView 不支持 automaticallyAdjustKeyboardInsets，手动补充真实键盘高度
  const [androidKeyboard, setAndroidKeyboard] = useState(0)
  useEffect(() => {
    if (Platform.OS !== 'android') return
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      setAndroidKeyboard(e.endCoordinates?.height ?? 0)
    })
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setAndroidKeyboard(0)
    })
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  const baseBottom = bottom ? 40 : floatingBottom
  const contentBottom =
    Platform.OS === 'android' && androidKeyboard > 0
      ? androidKeyboard + 32
      : baseBottom

  return (
    <SafeAreaView
      edges={
        bottom ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']
      }
      style={[frame, { flex: 1, backgroundColor: dark ? colors.dark : colors.paper }]}
    >
      {navigation}
      <ScrollView
        ref={ref}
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
              tintColor={dark ? colors.lime : colors.green}
              colors={[colors.green]}
            />
          ) : undefined
        }
        contentContainerStyle={{
          paddingHorizontal: pageGutter(width),
          paddingTop: 10,
          paddingBottom: contentBottom,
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
 * 支持可选液态玻璃底衬（surface）用于页面顶栏操作入口，内置 UI 线程弹簧微缩与轻触感。
 */
export function Icon({
  icon: Glyph,
  color,
  solid = false,
  size = 22,
  surface = false,
  dark,
  ...props
}: Action & {
  icon: AppIcon
  color?: string
  solid?: boolean
  size?: number
  surface?: boolean
  dark?: boolean
}) {
  const { colors, isDark } = useTheme()
  const night = dark ?? isDark
  const iconColor = color ?? (dark ? '#FFFFFF' : colors.ink)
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
          dark={night}
          glassStyle="regular"
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            // 仅在 iOS 叠加轻柔阴影，避免 Android Fabric 半透明遮罩下出现方形阴影伪影（PV05）
            boxShadow:
              Platform.OS === 'ios'
                ? night
                  ? '0 4px 14px rgba(0, 0, 0, 0.28)'
                  : '0 2px 8px rgba(32, 31, 27, 0.07)'
                : undefined,
          }}
        >
          <Glyph size={size} strokeWidth={1.85} color={iconColor} active={solid} />
        </LiquidSurface>
      ) : (
        <Glyph size={size} strokeWidth={1.85} color={iconColor} active={solid} />
      )}
    </SpringPressable>
  )
}

/**
 * 主/次操作按钮（Button）
 * 支持主品牌实心、柔和浅底（soft）、纯文字（plain）与高危（danger）风格，
 * 自动适配浅/深主题对比度，内置自定义 EditorialLoader 等待态与弹簧按压物理。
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
  const { colors, isDark, styles } = useTheme()
  const bg = plain
    ? 'transparent'
    : danger
      ? colors.dangerFill
      : soft
        ? colors.tint
        : colors.green
  const fg = plain
    ? danger
      ? colors.red
      : colors.green
    : soft
      ? colors.ink
      : danger
        ? colors.onDanger
        : colors.onPrimary

  return (
    <SpringPressable
      {...props}
      disabled={props.disabled || loading}
      haptic
      scaleTo={0.975}
      style={{
        flexDirection: 'row',
        gap: 8,
        minHeight: 50,
        backgroundColor: bg,
        paddingHorizontal: 18,
        borderRadius: radii.control,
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
              ? isDark
                ? 'rgba(255, 153, 101, 0.24)'
                : 'rgba(172, 57, 23, 0.18)'
              : danger
                ? 'rgba(255, 255, 255, 0.30)'
                : isDark
                  ? 'rgba(26, 20, 16, 0.24)'
                  : 'rgba(255, 255, 255, 0.28)'
          }
        />
      ) : Glyph ? (
        <Glyph size={20} color={fg} />
      ) : null}
      <Text style={[styles.label, { flexShrink: 1, color: fg }]}>
        {props.label}
      </Text>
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
  const { colors, styles } = useTheme()
  const color = dark ? '#FFFFFF' : colors.ink
  return (
    <View style={{ gap: 2 }}>
      <View
        style={[
          styles.spread,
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
            dark={dark || undefined}
            onPress={back}
          />
        )}
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[back ? styles.section : styles.heading, { color, flex: 1 }]}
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
  const { colors, styles } = useTheme()
  const bg =
    tone === 'dark'
      ? 'rgba(22, 30, 41, 0.72)'
      : tone === 'lime'
        ? colors.lime
        : colors.soft
  const fg =
    tone === 'dark' ? '#FFFFFF' : tone === 'lime' ? '#14171B' : colors.green
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: radii.pill,
        backgroundColor: bg,
      }}
    >
      <Text
        selectable={selectable}
        style={[styles.tag, { color: fg, letterSpacing: 0.3 }]}
      >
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
  const { colors, isDark } = useTheme()
  return (
    <View
      style={[
        {
          backgroundColor: colors.white,
          borderRadius: radii.card,
          borderCurve: 'continuous',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.line,
          boxShadow: isDark
            ? '0 4px 16px rgba(0, 0, 0, 0.22)'
            : '0 2px 10px rgba(32, 31, 27, 0.04)',
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}

/** 平滑滑动分段栏（Segments）：委托给 UI 线程驱动的 SlidingSegments，支持 TabPager 连续 progress 1:1 联动 */
export function Segments({
  items,
  active,
  select,
  dark,
  progress,
}: {
  items: string[]
  active: number
  select: (n: number) => void
  dark?: boolean
  progress?: SharedValue<number>
}) {
  return (
    <SlidingSegments
      items={items}
      active={active}
      select={select}
      dark={dark}
      progress={progress}
    />
  )
}

/** 支持内置静态资源 ID 或本机持久化 file:// / 远端 https:// 图片地址。 */
export type { MediaSource }

/**
 * 统一作品图像容器（Picture）
 * 委托底层 RemoteImage 统一处理缓存、骨架屏加载态与失败态兜底占位图，并约束统一宽高比与连续圆角。
 */
export function Picture({
  src,
  ratio = 1,
  radius = 12,
  focusY = 50,
  priority = 'normal',
  kind = 'photo',
}: {
  src: MediaSource
  ratio?: number
  radius?: number
  focusY?: number
  priority?: 'normal' | 'high'
  kind?: MediaPlaceholderKind
}) {
  const { colors } = useTheme()
  // 稳定 contentPosition 与样式对象引用，避免父组件重渲染时向 expo-image 传递新对象导致多余属性更新
  const contentPosition = useMemo(
    () => ({ top: `${focusY}%`, left: '50%' }) as const,
    [focusY],
  )
  const containerStyle = useMemo(
    () => ({
      width: '100%' as const,
      aspectRatio: ratio,
      borderRadius: radius,
      borderCurve: 'continuous' as const,
      backgroundColor: colors.tint,
    }),
    [ratio, radius, colors.tint],
  )
  return (
    <RemoteImage
      src={src}
      kind={kind}
      priority={priority}
      contentPosition={contentPosition}
      style={containerStyle}
    />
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
  const { colors, styles } = useTheme()
  return (
    <View
      style={{
        paddingVertical: 52,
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
            borderRadius: radii.card,
            borderCurve: 'continuous',
            backgroundColor: colors.soft,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 4,
          }}
        >
          <Glyph size={26} color={colors.green} />
        </View>
      ) : null}
      <Text style={[styles.section, { textAlign: 'center' }]}>{title}</Text>
      {body ? (
        <Text style={[styles.note, { textAlign: 'center', maxWidth: 280 }]}>
          {body}
        </Text>
      ) : null}
      {action ? (
        <View style={{ marginTop: 6, minWidth: 160 }}>{action}</View>
      ) : null}
    </View>
  )
}

/** 统一导出主题钩子、设计令牌与规范化业务控件，供全应用一站式引入 */
export {
  tapLight,
  radii,
  cinemaPalette,
  pageGutter,
  useTheme,
  useThemeMode,
  setThemeMode,
  type ThemeMode,
}
export {
  SectionHeader,
  ListRow,
  SettingRow,
  TextField,
  ChoicePills,
} from './Controls'
