import { memo } from 'react'
import { Pressable, View } from 'react-native'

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
  ({ label, value, disabled = false, onChange }: Props) => {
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
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <Text
          size={12.5}
          color={ak.fg}
          numberOfLines={1}
          style={{ flexShrink: 1, minWidth: 0 }}
        >
          {label}
        </Text>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
        <AkSwitch value={value} onChange={onChange} disabled={disabled} />
      </Pressable>
    )
  }
)
