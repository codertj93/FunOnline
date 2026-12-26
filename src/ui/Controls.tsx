/**
 * 规范化通用业务控件库（src/ui/Controls.tsx）
 *
 * 将各业务模块中反复出现的设置行、列表行、区块头、标准化输入框与胶囊单选组
 * 统一封装为自动响应全局日夜主题、无障碍与 48pt 触控热区的标准原语，
 * 避免各页面散落重复样式与硬编码色值。
 */
import { useState, type ReactNode, type RefObject } from 'react'
import {
  StyleSheet,
  useWindowDimensions,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type ReturnKeyTypeOptions,
  type StyleProp,
  type TextInputContentSizeChangeEvent,
  type TextInputInstance,
  type TextInputSelectionChangeEvent,
  type ViewStyle,
} from 'react-native'
import { ChevronRight, Close, type AppIcon } from './icons'
import { SpringPressable } from './Motion'
import { radii, useTheme } from './theme'
import { tapLight, tapSelection } from './haptics'

/** 标准化区块标题栏：左侧展示区块主标题，右侧可选挂载操作按钮（如「全部」「新建」）。 */
export function SectionHeader({
  title,
  actionLabel,
  onAction,
  actionIcon: ActionGlyph,
  style,
}: {
  title: string
  actionLabel?: string
  onAction?: () => void
  actionIcon?: AppIcon
  style?: StyleProp<ViewStyle>
}) {
  const { colors, styles } = useTheme()
  return (
    <View style={[styles.spread, style]}>
      <Text accessibilityRole="header" style={styles.section}>
        {title}
      </Text>
      {actionLabel && onAction ? (
        <SpringPressable
          label={actionLabel}
          haptic
          scaleTo={0.96}
          onPress={onAction}
          style={[styles.row, { gap: 4, minHeight: 44, paddingLeft: 8 }]}
        >
          {ActionGlyph ? <ActionGlyph size={16} color={colors.green} /> : null}
          <Text style={[styles.label, { color: colors.green, fontSize: 15 }]}>
            {actionLabel}
          </Text>
          {!ActionGlyph ? <ChevronRight size={16} color={colors.green} /> : null}
        </SpringPressable>
      ) : null}
    </View>
  )
}

/** 标准化列表行组件：统一图文混排间距、底部分割线与右侧附属操作槽。 */
export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  onPress,
  disabled = false,
  selected = false,
  divider = true,
  accessibilityLabel,
  style,
}: {
  title: string
  subtitle?: string
  leading?: ReactNode
  trailing?: ReactNode
  onPress?: () => void
  disabled?: boolean
  selected?: boolean
  divider?: boolean
  accessibilityLabel?: string
  style?: StyleProp<ViewStyle>
}) {
  const { colors, styles } = useTheme()
  const content = (
    <>
      {leading}
      <View style={{ flex: 1, gap: 3 }}>
        <Text
          numberOfLines={2}
          style={[styles.label, selected && { color: colors.green }]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={2} style={styles.caption}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </>
  )
  return (
    <View
      style={[
        styles.row,
        divider && styles.rule,
        {
          paddingVertical: 11,
          minHeight: 58,
          backgroundColor: selected ? colors.soft : 'transparent',
          borderRadius: selected ? radii.chip : 0,
        },
        style,
      ]}
    >
      {onPress ? (
        <SpringPressable
          label={accessibilityLabel ?? title}
          disabled={disabled}
          selected={selected}
          scaleTo={0.985}
          onPress={onPress}
          style={[styles.row, { flex: 1, gap: 13, minHeight: 48 }]}
        >
          {content}
        </SpringPressable>
      ) : (
        <View style={[styles.row, { flex: 1, gap: 13, minHeight: 48 }]}>
          {content}
        </View>
      )}
      {trailing}
    </View>
  )
}

/** 标准化设置项行组件：用于「我的 → 设置」与管理面板，内置图标、右侧值/箭头或自定义控件。 */
export function SettingRow({
  icon: Glyph,
  title,
  subtitle,
  valueText,
  onPress,
  trailing,
  divider = true,
  danger = false,
}: {
  icon?: AppIcon
  title: string
  subtitle?: string
  valueText?: string
  onPress?: () => void
  trailing?: ReactNode
  divider?: boolean
  danger?: boolean
}) {
  const { colors, styles } = useTheme()
  const iconColor = danger ? colors.red : colors.green
  const inner = (
    <View
      style={[
        styles.row,
        {
          flex: 1,
          gap: 13,
          minHeight: 58,
          paddingHorizontal: 16,
          paddingVertical: 12,
        },
      ]}
    >
      {Glyph ? (
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: radii.thumb,
            borderCurve: 'continuous',
            backgroundColor: danger ? 'rgba(178, 47, 36, 0.14)' : colors.soft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Glyph size={18} color={iconColor} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          style={[
            styles.label,
            danger && { color: colors.red },
          ]}
        >
          {title}
        </Text>
        {subtitle ? <Text style={styles.caption}>{subtitle}</Text> : null}
      </View>
      {valueText ? (
        <Text style={[styles.note, { maxWidth: 130 }]} numberOfLines={1}>
          {valueText}
        </Text>
      ) : null}
      {trailing ?? (onPress ? <ChevronRight size={18} color={colors.muted} /> : null)}
    </View>
  )
  return (
    <View style={divider ? styles.rule : undefined}>
      {onPress ? (
        <SpringPressable
          label={valueText ? `${title} ${valueText}` : title}
          scaleTo={0.99}
          onPress={() => {
            tapLight()
            onPress()
          }}
          style={{ width: '100%' }}
        >
          {inner}
        </SpringPressable>
      ) : (
        inner
      )}
    </View>
  )
}

/** 标准化文本输入控件：统一日夜边框、清空按钮、字数提示与多行编辑体验。 */
export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  minHeight,
  maxLength,
  clearLabel = '清除输入',
  keyboardType,
  returnKeyType,
  onSubmitEditing,
  onFocus,
  onBlur,
  onContentSizeChange,
  onSelectionChange,
  scrollEnabled,
  inputRef,
  autoFocus = false,
  errorText,
}: {
  label?: string
  value: string
  onChangeText: (text: string) => void
  placeholder?: string
  multiline?: boolean
  minHeight?: number
  maxLength?: number
  clearLabel?: string
  keyboardType?: KeyboardTypeOptions
  returnKeyType?: ReturnKeyTypeOptions
  onSubmitEditing?: () => void
  onFocus?: () => void
  onBlur?: () => void
  onContentSizeChange?: (e: TextInputContentSizeChangeEvent) => void
  onSelectionChange?: (e: TextInputSelectionChangeEvent) => void
  scrollEnabled?: boolean
  inputRef?: RefObject<TextInputInstance | null>
  autoFocus?: boolean
  errorText?: string
}) {
  const { colors, styles } = useTheme()
  const [focused, setFocused] = useState(false)
  const count = Array.from(value).length
  return (
    <View style={{ gap: 6 }}>
      {label || maxLength ? (
        <View style={styles.spread}>
          {label ? <Text style={styles.note}>{label}</Text> : <View />}
          {maxLength ? (
            <Text
              style={[
                styles.caption,
                count > maxLength && { color: colors.red },
              ]}
            >
              {count} / {maxLength}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          backgroundColor: colors.white,
          borderColor: errorText
            ? colors.red
            : focused
              ? colors.green
              : colors.line,
          borderWidth: focused || errorText ? 1.5 : 1,
          borderRadius: radii.control,
          borderCurve: 'continuous',
          paddingLeft: 14,
          paddingRight: !multiline && value.length > 0 ? 4 : 14,
        }}
      >
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          multiline={multiline}
          autoFocus={autoFocus}
          keyboardType={keyboardType}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          onFocus={() => {
            setFocused(true)
            onFocus?.()
          }}
          onBlur={() => {
            setFocused(false)
            onBlur?.()
          }}
          onContentSizeChange={onContentSizeChange}
          onSelectionChange={onSelectionChange}
          scrollEnabled={scrollEnabled}
          textAlignVertical={multiline ? 'top' : 'center'}
          style={{
            flex: 1,
            fontSize: 16,
            lineHeight: multiline ? 24 : 21,
            color: colors.ink,
            minHeight: minHeight ?? (multiline ? 150 : 50),
            paddingVertical: 13,
          }}
        />
        {!multiline && value.length > 0 ? (
          <SpringPressable
            label={clearLabel}
            scaleTo={0.9}
            onPress={() => onChangeText('')}
            style={{
              width: 44,
              height: 44,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Close size={16} color={colors.muted} />
          </SpringPressable>
        ) : null}
      </View>
      {errorText ? (
        <Text style={[styles.caption, { color: colors.red }]}>{errorText}</Text>
      ) : null}
    </View>
  )
}

/** 标准化胶囊选项组：用于主题三态切换、随笔分类与筛选标签。 */
export function ChoicePills<T extends string>({
  options,
  value,
  onChange,
  stretch = false,
}: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (next: T) => void
  stretch?: boolean
}) {
  const { colors, styles } = useTheme()
  const { fontScale, width } = useWindowDimensions()
  const equalWidth = stretch && fontScale <= 1.15 && width >= 375
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
      }}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <SpringPressable
            key={opt.value}
            label={opt.label}
            selected={active}
            scaleTo={0.96}
            onPress={() => {
              if (!active) tapSelection()
              onChange(opt.value)
            }}
            style={{
              flex: equalWidth ? 1 : undefined,
              maxWidth: '100%',
              paddingVertical: 6,
              minHeight: 44,
              paddingHorizontal: 14,
              borderRadius: radii.chip,
              borderCurve: 'continuous',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: active ? colors.green : colors.tint,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: active ? colors.green : colors.line,
            }}
          >
            <Text
              style={[
                styles.note,
                {
                  textAlign: 'center',
                  fontWeight: active ? '700' : '500',
                  color: active ? colors.onPrimary : colors.ink,
                },
              ]}
            >
              {opt.label}
            </Text>
          </SpringPressable>
        )
      })}
    </View>
  )
}
