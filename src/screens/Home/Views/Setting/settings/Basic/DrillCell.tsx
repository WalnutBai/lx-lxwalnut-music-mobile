import { memo } from 'react'
import { Pressable, StyleSheet } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../../prts/useAk'

interface Props {
  label: string
  labelEn?: string
  value: boolean
  odd?: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}

export default memo(({ label, labelEn, value, odd = false, disabled = false, onChange }: Props) => {
  const { ak, s } = useAk()

  return (
    <Pressable
      onPress={() => {
        if (disabled) return
        onChange(!value)
      }}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value, disabled }}
      style={{
        flex: 1,
        minHeight: s(40),
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: s(10),
        paddingVertical: s(4),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: value ? ak.accent : ak.borderSubtle,
        backgroundColor: value ? ak.accentSubtle : odd ? ak.surface2 : 'transparent',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text
        size={12}
        color={value ? ak.fg : ak.fgMuted}
        numberOfLines={1}
        style={{ flex: 1, fontWeight: value ? '700' : '400' }}
      >
        {label}
      </Text>
      {labelEn ? (
        <Text size={8} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
          {labelEn}
        </Text>
      ) : null}
    </Pressable>
  )
})
