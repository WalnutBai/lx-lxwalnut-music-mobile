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
  ({ title, right, onDragClose, fill = false, children }: SheetFrameProps) => {
    const { ak, s, bottomInset, palette } = useSheetPalette()
    const { height: windowHeight } = useWindowSize()
    const maxH = Math.max(0, Math.floor(windowHeight * 0.9))

    return (
      <View
        style={{
          flex: fill ? 1 : undefined,
          maxHeight: maxH,
          borderTopLeftRadius: s(SHEET.radius),
          borderTopRightRadius: s(SHEET.radius),
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: ak.accentMuted,
          overflow: 'hidden',
          paddingBottom: Math.max(bottomInset, s(16)),
        }}
        renderToHardwareTextureAndroid
      >
        <PanelSheetBackground />
        <PanelHandle
          onDragClose={onDragClose ?? (() => {})}
          marginTop={s(SHEET.gripH) - 6}
          marginBottom={0}
        />
        <View
          style={{
            height: s(SHEET.titleH),
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: s(14),
          }}
        >
          <View style={{ width: s(46) }} />
          <Text
            size={16}
            color={palette.fg}
            numberOfLines={1}
            style={{ flex: 1, textAlign: 'center', fontWeight: '700' }}
          >
            {title}
          </Text>
          <View style={{ width: s(46), alignItems: 'flex-end' }}>{right}</View>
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
    const rowHeight = s(height ?? SHEET.rowH)
    const content = (
      <>
        {icon ? (
          <View style={{ width: s(26), alignItems: 'flex-start', marginRight: s(10) }}>{icon}</View>
        ) : null}
        <Text
          size={15}
          color={danger ? palette.danger : palette.fg}
          numberOfLines={1}
          style={{ flexShrink: 1 }}
        >
          {label}
        </Text>
      </>
    )

    if (trailing) {
      return (
        <View
          style={{
            height: rowHeight,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: s(16),
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            onPress={disabled ? undefined : onPress}
            style={({ pressed }) => ({
              flex: 1,
              height: '100%',
              flexDirection: 'row',
              alignItems: 'center',
              opacity: disabled ? 0.4 : pressed ? 0.55 : 1,
            })}
          >
            {content}
          </Pressable>
          <View style={{ paddingLeft: s(10) }}>{trailing}</View>
        </View>
      )
    }

    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        onPress={disabled ? undefined : onPress}
        style={({ pressed }) => ({
          height: rowHeight,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(16),
          opacity: disabled ? 0.4 : pressed ? 0.55 : 1,
        })}
      >
        {content}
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
