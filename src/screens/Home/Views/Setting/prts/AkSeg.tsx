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
}

const HEIGHT = { sm: 26, md: 30, lg: 34 }
const FONT = { sm: 12.5, md: 12, lg: 12.5 }

export default memo(
  ({ options, activeId, onSelect, size = 'md', stretch = false, disabled = false }: Props) => {
    const { ak, s } = useAk()
    const h = s(HEIGHT[size])
    const fs = FONT[size]

    const body = useMemo(
      () =>
        options.map((option, index) => {
          const active = option.id === activeId
          return (
            <Pressable
              key={option.id}
              onPress={() => {
                if (!disabled) onSelect(option.id)
              }}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityState={{ checked: active, disabled }}
              style={{
                flexGrow: stretch ? 1 : 0,
                flexShrink: 0,
                flexBasis: stretch ? 0 : undefined,
                paddingHorizontal: s(stretch ? 6 : 12),
                height: h,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: active ? ak.accent : 'transparent',
                borderLeftWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                borderLeftColor: ak.borderSubtle,
              }}
            >
              <Text
                size={fs}
                color={active ? ak.accentFg : ak.fgSecondary}
                numberOfLines={1}
                style={{ fontWeight: active ? '700' : '500' }}
              >
                {option.label}
              </Text>
            </Pressable>
          )
        }),
      [options, activeId, onSelect, disabled, h, fs, ak]
    )

    return (
      <View
        accessibilityRole="radiogroup"
        style={{
          flexDirection: 'row',
          alignSelf: stretch ? 'stretch' : 'center',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ak.border,
          opacity: disabled ? 0.45 : 1,
        }}
      >
        {body}
      </View>
    )
  }
)
