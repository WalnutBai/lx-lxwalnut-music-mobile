import { memo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../../prts/useAk'

interface Option {
  id: string
  label: string
}

interface Props {
  label: string
  labelEn?: string
  value: string
  options?: Option[]
  last?: boolean
  onChange: (id: string) => void
}

const DEFAULT_OPTIONS: Option[] = [
  { id: 'left', label: '左' },
  { id: 'center', label: '中' },
  { id: 'right', label: '右' },
]

export default memo(
  ({ label, labelEn, value, options = DEFAULT_OPTIONS, last = false, onChange }: Props) => {
    const { ak, s } = useAk()

    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: s(44),
          paddingLeft: s(14),
          paddingRight: s(12),
          borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
          borderBottomColor: ak.borderSubtle,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text size={14} color={ak.fg} numberOfLines={1} style={{ fontWeight: '600' }}>
            {label}
          </Text>
          {labelEn ? (
            <Text size={8.5} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
              {labelEn}
            </Text>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', gap: s(6) }}>
          {options.map((option) => {
            const active = option.id === value
            return (
              <Pressable
                key={option.id}
                onPress={() => onChange(option.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={{
                  paddingHorizontal: s(9),
                  paddingVertical: s(4),
                  borderWidth: s(1),
                  borderColor: active ? ak.accent : ak.borderSubtle,
                  backgroundColor: active ? ak.accentSubtle : 'transparent',
                }}
              >
                <Text size={11} color={active ? ak.fg : ak.fgMuted}>
                  {option.label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>
    )
  }
)
