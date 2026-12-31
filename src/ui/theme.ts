/**
 * 全局应用主题引擎（浅色 / 深色 / 跟随系统）
 *
 * 设计约束：
 * 1. 浅色模式延续美术馆纸白（#FCFAF5）与深陶橙（#AC3917）；
 * 2. 深色模式采用深邃墨岩（#121417）、柔和暗卡（#1B1F25）与亮杏橙（#FF9965），保证对比度满足 WCAG AA；
 * 3. 用户选择通过 SQLite preferences（key='appTheme'）持久化，默认跟随系统（'system'）；
 * 4. 纯函数 resolveColorScheme 与色板独立导出，供单测直接覆盖而无需 React Native 原生环境。
 */
import { useMemo } from 'react'
import { Platform, StyleSheet, useColorScheme } from 'react-native'
import { create } from 'zustand'
import { readJsonPref, writeJsonPref } from '@/data/storage'
import { recordFault } from '@/platform/diagnostics'

export type ThemeMode = 'system' | 'light' | 'dark'
export type ColorScheme = 'light' | 'dark'

/** 全站统一圆角设计令牌：消除各页零散硬编码，确保卡片、控件、封面与弹层视觉高度一致。 */
export const radii = {
  /** 标准信息卡片与 Toast 浮层 */
  card: 16,
  /** 输入框、主按钮与弹框操作按钮 */
  control: 14,
  /** 筛选胶囊、标签选项与统计小块 */
  chip: 12,
  /** 大图封面、文章题图与壁纸网格 */
  media: 12,
  /** 列表缩略图与方形唱片封套 */
  thumb: 10,
  /** 轻量弹出面板（如阅读排版设置） */
  modal: 20,
  /** 底部上滑抽屉与确认面板 */
  sheet: 28,
  /** 底部悬浮胶囊（导航底栏、迷你条与伴读条） */
  dock: 32,
  /** 全圆角徽章与按钮 */
  pill: 999,
} as const

/** 全站统一水平页边距：窄屏 16pt、常规手机 20pt、宽屏/平板 24pt，保证顶栏与正文同一垂直对齐线。 */
export function pageGutter(usableWidth: number): number {
  return usableWidth < 360 ? 16 : usableWidth >= 600 ? 24 : 20
}

/** 浅色主题语义色板 */
export const lightPalette = {
  paper: '#FCFAF5',
  white: '#FFFFFF',
  tint: '#F1EDE7',
  ink: '#201F1B',
  muted: '#65605A',
  line: '#E7E2DA',
  green: '#AC3917',
  dark: '#14171B',
  darkSurface: '#24262A',
  lime: '#FF9965',
  red: '#B22F24',
  /** 实心高危按钮填充与前景令牌（PV04：与文字色拆分，确保 WCAG AA ≥ 4.5:1） */
  dangerFill: '#B22F24',
  onDanger: '#FFFFFF',
  soft: '#F2E6DA',
  shimmer: '#E6E3D9',
  sheet: '#FAF8F2',
  sheetButton: '#EAE8DF',
  /** 模态遮罩中性暖暗幕，替代带色偏的旧遮罩，兼容纸白与暗幕界面 */
  scrimBackdrop: 'rgba(18, 17, 15, 0.42)',
  /** 底部抽屉顶部拖拽把手（Grabber） */
  sheetHandle: '#CFC8BD',
  /** 底部弹层选项常态背景与细描边 */
  sheetOptionBg: '#F1EDE6',
  sheetOptionBorder: '#E2DBD0',
  /** 底部弹层选项选中态背景与强调描边（与 colors.green 对比度 ≥ 5.5:1） */
  sheetOptionSelectedBg: '#F5E7DC',
  sheetOptionSelectedBorder: '#AC3917',
  /** 顶部灵动 Toast 浮层语义色（常规态 / 警示态均满足 WCAG AA ≥ 4.5:1） */
  toastSurface: '#FAF7F0',
  toastInk: '#201F1B',
  toastBorder: 'rgba(32, 31, 27, 0.12)',
  toastAccent: '#AC3917',
  toastErrorBg: '#B22F24',
  toastErrorInk: '#FFFFFF',
  onPrimary: '#FFFFFF',
  glassTint: 'rgba(252, 250, 245, 0.46)',
  glassSolid: '#FCFAF5',
  glassBorder: 'rgba(32, 31, 27, 0.12)',
  tabLens: 'rgba(174, 60, 21, 0.1)',
  tabLensBorder: 'rgba(174, 60, 21, 0.09)',
} as const

/** 深色主题语义色板 */
export const darkPalette: Record<keyof typeof lightPalette, string> = {
  paper: '#121417',
  white: '#1B1F25',
  tint: '#252A32',
  ink: '#F3EFE8',
  muted: '#9EA3AC',
  line: '#2B3038',
  green: '#FF9965',
  dark: '#0C0E11',
  darkSurface: '#22262D',
  lime: '#FFAD80',
  /** 深色纯文字警示色（对深底 #121417 / #1B1F25 对比度 ≥ 5.5:1） */
  red: '#E56B5B',
  /** 深色实心破坏性按钮背景与白字前景（PV04：#FFFFFF on #B83426 约 5.79:1 ≥ 4.5:1） */
  dangerFill: '#B83426',
  onDanger: '#FFFFFF',
  soft: '#33241D',
  shimmer: '#232830',
  sheet: '#1B1F25',
  sheetButton: '#282D36',
  /** 深色模态中性遮罩，层次分明且不发绿 */
  scrimBackdrop: 'rgba(4, 6, 9, 0.62)',
  /** 深色抽屉顶部拖拽把手 */
  sheetHandle: '#464C58',
  /** 深色弹层选项常态背景与细描边 */
  sheetOptionBg: '#252A33',
  sheetOptionBorder: '#343A45',
  /** 深色弹层选项选中态背景与亮杏橙描边（与 colors.green 对比度 ≥ 6.8:1） */
  sheetOptionSelectedBg: '#36251D',
  sheetOptionSelectedBorder: '#FF9965',
  /** 深色顶部灵动 Toast 浮层语义色（常规态 / 警示态均满足 WCAG AA ≥ 4.5:1） */
  toastSurface: '#1D232D',
  toastInk: '#F3EFE8',
  toastBorder: 'rgba(255, 255, 255, 0.15)',
  toastAccent: '#FF9965',
  toastErrorBg: '#9E2C22',
  toastErrorInk: '#FFFFFF',
  onPrimary: '#1A1410',
  glassTint: 'rgba(20, 24, 30, 0.62)',
  glassSolid: '#171C23',
  glassBorder: 'rgba(255, 153, 101, 0.2)',
  tabLens: 'rgba(255, 153, 101, 0.18)',
  tabLensBorder: 'rgba(255, 153, 101, 0.16)',
}

export type Palette = typeof darkPalette

/**
 * 沉浸媒体影院语义色板（UI-01）：
 * 统一画报深色封面、全屏大图预览、黑胶播放器与横屏视频播放器的暗幕对比度与控制条层次，
 * 避免各深色沉浸页分散硬编码色值。
 */
export const cinemaPalette = {
  backdrop: '#090C11',
  surface: '#141922',
  scrimTop: 'rgba(6, 10, 18, 0.78)',
  scrimBottom: 'rgba(6, 10, 18, 0.88)',
  pill: 'rgba(18, 22, 30, 0.76)',
  pillBorder: 'rgba(255, 255, 255, 0.16)',
  ink: '#FFFFFF',
  muted: 'rgba(255, 255, 255, 0.76)',
  subtle: 'rgba(255, 255, 255, 0.48)',
  accent: '#FF9965',
  trackBg: 'rgba(255, 255, 255, 0.24)',
  trackBuffered: 'rgba(255, 255, 255, 0.46)',
} as const

const validModes: readonly ThemeMode[] = ['system', 'light', 'dark']

/** 校验并还原持久化的主题模式，损坏或未知值一律安全回落至跟随系统。 */
export function parseThemeMode(raw: string | undefined): ThemeMode {
  if (!raw) return 'system'
  try {
    const parsed: unknown = JSON.parse(raw)
    if (
      typeof parsed === 'string' &&
      validModes.includes(parsed as ThemeMode)
    ) {
      return parsed as ThemeMode
    }
  } catch {
    /* ignore malformed preference */
  }
  return 'system'
}

/** 根据用户偏好与系统外观解析最终生效的浅色/深色方案。 */
export function resolveColorScheme(
  mode: ThemeMode,
  systemScheme: 'light' | 'dark' | null | undefined,
): ColorScheme {
  if (mode === 'light' || mode === 'dark') return mode
  return systemScheme === 'dark' ? 'dark' : 'light'
}

const useThemeStore = create<{ mode: ThemeMode }>(() => ({
  mode: readJsonPref('appTheme', parseThemeMode),
}))

/**
 * 切换全局应用主题并同步写入本机 SQLite 偏好。
 * 写入失败时返回 false、按 themeWrite 独立记账并保留原持久化状态，避免假成功（E03 / E22）。
 */
export function setThemeMode(mode: ThemeMode): boolean {
  if (!validModes.includes(mode)) return false
  if (!writeJsonPref('appTheme', mode)) {
    recordFault('themeWrite')
    return false
  }
  useThemeStore.setState({ mode })
  return true
}

/** 读取当前用户设置的主题模式（system / light / dark）。 */
export function useThemeMode(): ThemeMode {
  return useThemeStore((state) => state.mode)
}

/** 根据当前色板构建标准排版与基础布局样式表。 */
export function buildTypography(colors: Palette) {
  return StyleSheet.create({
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
      color: colors.green,
    },
    heading: {
      fontSize: 32,
      lineHeight: 40,
      fontWeight: '700',
      letterSpacing: -0.6,
      color: colors.ink,
    },
    feature: {
      fontFamily: Platform.select({ ios: 'Songti SC', android: 'serif' }),
      fontSize: 27,
      lineHeight: 36,
      fontWeight: '700',
      color: colors.ink,
    },
    caption: {
      fontSize: 13,
      lineHeight: 19,
      fontWeight: '400',
      color: colors.muted,
      fontVariant: ['tabular-nums'],
    },
    title: {
      fontSize: 23,
      lineHeight: 31,
      fontWeight: '600',
      color: colors.ink,
      letterSpacing: -0.4,
    },
    section: {
      fontSize: 20,
      lineHeight: 27,
      fontWeight: '700',
      letterSpacing: -0.2,
      color: colors.ink,
    },
    body: { fontSize: 16, lineHeight: 25, color: colors.ink },
    label: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: colors.ink },
    note: {
      fontSize: 14,
      lineHeight: 21,
      color: colors.muted,
      fontVariant: ['tabular-nums'],
    },
    tag: {
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '600',
      letterSpacing: 0.4,
      color: colors.green,
    },
    rule: {
      borderBottomColor: colors.line,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    input: {
      fontSize: 16,
      color: colors.ink,
      backgroundColor: colors.white,
      borderColor: colors.line,
      borderWidth: 1,
      borderRadius: radii.control,
      borderCurve: 'continuous',
      minHeight: 50,
      paddingHorizontal: 14,
      paddingVertical: 13,
    },
  })
}

const lightStyles = buildTypography(lightPalette)
const darkStyles = buildTypography(darkPalette)

/** 读取当前生效的完整主题对象（自动响应系统深浅切换与手动设置）。 */
export function useTheme() {
  const mode = useThemeMode()
  const systemScheme = useColorScheme()
  const scheme = resolveColorScheme(mode, systemScheme)
  const isDark = scheme === 'dark'
  return useMemo(
    () => ({
      mode,
      scheme,
      isDark,
      colors: isDark ? darkPalette : lightPalette,
      styles: isDark ? darkStyles : lightStyles,
    }),
    [mode, scheme, isDark],
  )
}
