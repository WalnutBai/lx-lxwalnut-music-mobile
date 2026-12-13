import { memo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../../prts/useAk'

interface Option {
  readonly id: string
  readonly label: string
}

interface Props {
  label: string
  labelEn?: string
  title?: string
  value: string
  options: readonly Option[]
  onChange: (id: string) => void
  last?: boolean
}

export default memo(({ label, labelEn, value, options, onChange, last = false }: Props) => {
  const { ak, s } = useAk()

  return (
    <View
      style={{
        paddingLeft: s(14),
        paddingRight: s(12),
        paddingTop: s(10),
        paddingBottom: s(10),
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: ak.borderSubtle,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(8) }}>
        <Text size={14} color={ak.fg} numberOfLines={1} style={{ fontWeight: '700' }}>
          {label}
        </Text>
        {labelEn ? (
          <Text size={8.5} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
            {labelEn}
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(8), marginTop: s(8) }}>
        {options.map((option) => {
          const active = option.id === value
          return (
            <Pressable
              key={option.id}
              onPress={() => onChange(option.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              style={{
                paddingHorizontal: s(10),
                paddingVertical: s(5),
                borderWidth: s(1),
                borderColor: active ? ak.accent : ak.borderSubtle,
                backgroundColor: active ? ak.accentSubtle : 'transparent',
              }}
            >
              <Text size={11} color={active ? ak.fg : ak.fgMuted} style={{ fontWeight: active ? '700' : '400' }}>
                {option.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
})
