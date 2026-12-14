import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import useBottomInset from '@/hooks/useBottomInset'
import { useWindowSize } from '@/utils/hooks'

export const SHEET = {
  radius: 14,
  gripH: 18,
  titleH: 44,
  cardRadius: 14,
  cardGap: 10,
  rowH: 52,
  padBottom: 12,
  padX: 12,
} as const

export const useSheetPalette = () => {
  const { ak, s } = useAk()
  const bottomInset = useBottomInset()
  const palette = {
    sheet: ak.isDark ? '#161618' : '#ffffff',
    card: ak.isDark ? '#2a2a2d' : '#f4f4f6',
    chip: ak.isDark ? '#2a2a2d' : '#f0f0f2',
    fg: ak.isDark ? '#ffffff' : '#16181b',
    fg2: ak.isDark ? 'rgba(255,255,255,.6)' : 'rgba(22,24,27,.6)',
    fg3: ak.isDark ? 'rgba(255,255,255,.38)' : 'rgba(22,24,27,.38)',
    danger: ak.danger,
    accent: ak.accent,
    accentFg: ak.accentFg,
    isDark: ak.isDark,
  }
  return { ak, s, bottomInset, palette }
}

interface SheetFrameProps {
  title: string
  right?: ReactNode
  onDragClose?: () => void
  fill?: boolean
  children?: ReactNode
}

export const SheetFrame = memo(
  ({ title, onDragClose, fill = false, children }: SheetFrameProps) => {
    const { ak, s, bottomInset, palette } = useSheetPalette()
    const { height: windowHeight } = useWindowSize()
    const maxH = Math.max(0, Math.floor(windowHeight * 0.9))

    return (
      <View
        style={{
          flex: fill ? 1 : undefined,
          borderTopLeftRadius: s(SHEET.radius),
          borderTopRightRadius: s(SHEET.radius),
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: ak.accentMuted,
          overflow: 'hidden',
          maxHeight: maxH,
          paddingBottom: Math.max(bottomInset, s(16)),
        }}
      >
        <PanelSheetBackground />
        <PanelHandle
          onDragClose={onDragClose ?? (() => {})}
          marginTop={s(SHEET.gripH) - 6}
          marginBottom={0}
        />
        <View style={{ height: s(SHEET.titleH), alignItems: 'center', justifyContent: 'center' }}>
          <Text size={16} color={palette.fg} style={{ fontWeight: '700' }}>
            {title}
          </Text>
        </View>
        {children}
      </View>
    )
  }
)

export const SheetCard = memo(({ children, style }: { children?: ReactNode; style?: object }) => {
  const { s, palette } = useSheetPalette()
  return (
    <View
      style={[
        {
          marginHorizontal: s(SHEET.padX),
          borderRadius: s(SHEET.cardRadius),
          backgroundColor: palette.card,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {children}
    </View>
  )
})

interface SheetRowProps {
  label: string
  icon?: ReactNode
  trailing?: ReactNode
  danger?: boolean
  disabled?: boolean
  height?: number
  onPress?: () => void
}

export const SheetRow = memo(
  ({ label, icon, trailing, danger = false, disabled = false, height, onPress }: SheetRowProps) => {
    const { s, palette } = useSheetPalette()

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        onPress={disabled ? undefined : onPress}
        style={({ pressed }) => ({
          height: s(height ?? SHEET.rowH),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(16),
          opacity: disabled ? 0.4 : pressed ? 0.55 : 1,
        })}
      >
        {icon ? <View style={{ width: s(26), alignItems: 'flex-start' }}>{icon}</View> : null}
        <Text
          size={15}
          color={danger ? palette.danger : palette.fg}
          numberOfLines={1}
          style={{ flexShrink: 1 }}
        >
          {label}
        </Text>
        {trailing ? (
          <View style={{ marginLeft: 'auto', paddingLeft: s(10) }}>{trailing}</View>
        ) : null}
      </Pressable>
    )
  }
)

export const SheetSeparator = memo(() => {
  const { s, palette } = useSheetPalette()
  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        marginLeft: s(16),
        backgroundColor: palette.isDark ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.05)',
      }}
    />
  )
})

export const estimateSheetFrameHeight = (s: (v: number) => number, rows: number, extra = 0) =>
  s(SHEET.gripH) +
  s(SHEET.titleH) +
  s(SHEET.cardGap) +
  extra +
  rows * s(SHEET.rowH) +
  s(SHEET.padBottom)
