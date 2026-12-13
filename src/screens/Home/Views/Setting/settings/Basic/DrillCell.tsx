import { memo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import AkSwitch from '../../prts/AkSwitch'
import { useAk } from '../../prts/useAk'

interface Props {
  label: string
  labelEn?: string
  value: boolean
  odd?: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}

const CELL_H = 44

export default memo(
  ({ label, labelEn, value, odd = false, disabled = false, onChange }: Props) => {
    const { ak, s } = useAk()

    return (
      <Pressable
        onPress={() => {
          if (disabled) return
          onChange(!value)
        }}
        accessibilityRole="switch"
        accessibilityState={{ checked: value, disabled }}
        style={{
          width: '50%',
          height: s(CELL_H),
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: s(12),
          paddingRight: s(10),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: ak.border,
          borderRightWidth: odd ? StyleSheet.hairlineWidth : 0,
          borderRightColor: ak.border,
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <View
          style={{
            width: s(2),
            height: s(15),
            marginRight: s(8),
            backgroundColor: value ? ak.accent : ak.borderStrong,
          }}
        />
        <Text
          size={12.5}
          color={ak.fgSecondary}
          numberOfLines={1}
          style={{ flexShrink: 1, minWidth: 0 }}
        >
          {label}
        </Text>
        {labelEn ? (
          <Text
            size={7.5}
            color={ak.fgSubtle}
            numberOfLines={1}
            style={{
              marginLeft: s(5),
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(7.5) * 0.12,
              flexShrink: 0,
            }}
          >
            {labelEn}
          </Text>
        ) : null}
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
        <AkSwitch value={value} onChange={onChange} disabled={disabled} />
      </Pressable>
    )
  }
)
