import { memo, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from './useAk'
import { AK_SHAPE } from './tokens'

export type AkButtonVariant =
  | 'default'
  | 'primary'
  | 'contrast'
  | 'ghost'
  | 'danger'
  | 'dangerGhost'

export type AkButtonSize = 'sm' | 'md' | 'lg'

interface Props {
  onPress?: () => void
  children: ReactNode
  labelEn?: string
  variant?: AkButtonVariant
  disabled?: boolean
  size?: AkButtonSize
  stretch?: boolean
  accessibilityLabel?: string
}

const HEIGHT = { sm: 30, md: 36, lg: 44 } as const
const BAR_W = { sm: 2, md: 3, lg: 3 } as const
const PAD_X = { sm: 11, md: 14, lg: 14 } as const
const FONT_SIZE = { sm: 12, md: 14, lg: 15 } as const

export default memo(
  ({
    onPress,
    children,
    labelEn,
    variant = 'default',
    disabled = false,
    size = 'md',
    stretch = false,
    accessibilityLabel,
  }: Props) => {
    const { ak, s } = useAk()

    const height = s(HEIGHT[size])
    const barW = s(BAR_W[size])
    const padX = s(PAD_X[size])
    const fontSize = FONT_SIZE[size]
    const topLight = ak.isDark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.72)'

    const palette = {
      default: {
        bg: ak.surface2,
        fg: ak.fg,
        fgMuted: ak.fgMuted,
        bd: ak.borderStrong,
        top: topLight,
        bar: ak.accent,
      },
      primary: {
        bg: ak.accent,
        fg: ak.accentFg,
        fgMuted: ak.accentFg,
        bd: ak.accent,
        top: 'rgba(255,255,255,0.40)',
        bar: 'rgba(255,255,255,0.55)',
      },
      contrast: {
        bg: ak.inverseBg,
        fg: ak.inverseFg,
        fgMuted: ak.inverseFg,
        bd: ak.inverseBg,
        top: 'rgba(255,255,255,0.26)',
        bar: ak.accent,
      },
      ghost: {
        bg: 'transparent',
        fg: ak.fgSecondary,
        fgMuted: ak.fgMuted,
        bd: 'transparent',
        top: 'transparent',
        bar: 'transparent',
      },
      danger: {
        bg: ak.danger,
        fg: '#ffffff',
        fgMuted: 'rgba(255,255,255,0.72)',
        bd: ak.danger,
        top: 'rgba(255,255,255,0.32)',
        bar: 'rgba(0,0,0,0.34)',
      },
      dangerGhost: {
        bg: 'transparent',
        fg: ak.danger,
        fgMuted: ak.danger,
        bd: ak.danger,
        top: 'transparent',
        bar: ak.danger,
      },
    }[variant]

    const showBar = variant !== 'ghost'
    const isDisabled = disabled || !onPress

    return (
      <Pressable
        onPress={onPress}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel={
          accessibilityLabel ?? (typeof children === 'string' ? children : undefined)
        }
        accessibilityState={{ disabled: isDisabled }}
        style={({ pressed }) => ({
          minHeight: height,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          paddingLeft: padX + (showBar ? barW : 0),
          paddingRight: padX,
          backgroundColor: palette.bg,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: palette.bd,
          borderTopColor: palette.top,
          borderRadius: s(AK_SHAPE.radiusSm),
          overflow: 'hidden',
          opacity: isDisabled ? 0.45 : pressed ? 0.8 : 1,
          alignSelf: stretch ? 'stretch' : 'flex-start',
          flexGrow: 0,
          flexShrink: 0,
        })}
      >
        {showBar ? (
          <View
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: barW,
              backgroundColor: palette.bar,
            }}
          />
        ) : null}
        <Text
          size={fontSize}
          color={palette.fg}
          numberOfLines={1}
          style={{ fontWeight: '600', letterSpacing: s(fontSize) * 0.04 }}
        >
          {children}
        </Text>
        {labelEn ? (
          <Text
            size={9}
            color={palette.fgMuted}
            numberOfLines={1}
            style={{
              marginLeft: s(7),
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(9) * 0.14,
              textTransform: 'uppercase',
              opacity: 0.8,
            }}
          >
            {labelEn}
          </Text>
        ) : null}
      </Pressable>
    )
  }
)
