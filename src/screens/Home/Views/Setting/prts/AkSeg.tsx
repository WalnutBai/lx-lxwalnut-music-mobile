import { memo, useMemo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { useAk } from './useAk'

export interface AkSegOption {
  id: string
  label: string
}

interface Props {
  options: AkSegOption[]
  activeId?: string
  onSelect: (id: string) => void
  size?: 'sm' | 'md' | 'lg'
  stretch?: boolean
  disabled?: boolean
  plain?: boolean
  fontSize?: number
}

const HEIGHT = { sm: 26, md: 30, lg: 34 }
const FONT = { sm: 12.5, md: 12, lg: 12.5 }

export default memo(
  ({
    options,
    activeId,
    onSelect,
    size = 'md',
    stretch = false,
    disabled = false,
    plain = false,
    fontSize,
  }: Props) => {
    const { ak, s } = useAk()
    const h = s(HEIGHT[size])
    const fs = fontSize ?? FONT[size]
    const pad = s(2)
    const segRadius = h / 2

    const body = useMemo(
      () =>
        options.map((option, index) => {
          const active = option.id === activeId
          const prevActive = index > 0 && options[index - 1].id === activeId
          return (
            <Pressable
              key={option.id}
              onPress={() => {
                if (!disabled) onSelect(option.id)
              }}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{ checked: active, disabled }}
              style={({ pressed }) => ({
                flexGrow: stretch ? 1 : 0,
                flexShrink: 0,
                flexBasis: stretch ? 0 : undefined,
                paddingHorizontal: s(stretch ? 6 : 12),
                height: h,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: plain
                  ? pressed && !disabled
                    ? ak.accentSubtle
                    : 'transparent'
                  : active
                    ? ak.accent
                    : 'transparent',
                borderRadius: segRadius,
                borderLeftWidth:
                  plain || index === 0 || active || prevActive
                    ? 0
                    : StyleSheet.hairlineWidth,
                borderLeftColor: ak.borderSubtle,
                opacity: pressed && plain && !disabled ? 0.72 : 1,
              })}
            >
              <Text
                size={fs}
                color={plain ? (active ? ak.accent : ak.fg) : active ? ak.accentFg : ak.fg}
                numberOfLines={1}
                style={{ fontWeight: active ? '700' : '500' }}
              >
                {option.label}
              </Text>
            </Pressable>
          )
        }),
      [options, activeId, onSelect, disabled, h, fs, ak, segRadius, plain, stretch]
    )

    return (
      <View
        accessibilityRole="radiogroup"
        style={
          plain
            ? {
                flexDirection: 'row',
                alignSelf: 'stretch',
                gap: s(4),
                opacity: disabled ? 0.45 : 1,
              }
            : {
                flexDirection: 'row',
                alignSelf: stretch ? 'stretch' : 'center',
                padding: pad,
                borderRadius: segRadius + pad,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: ak.border,
                opacity: disabled ? 0.45 : 1,
              }
        }
      >
        {body}
      </View>
    )
  }
)
