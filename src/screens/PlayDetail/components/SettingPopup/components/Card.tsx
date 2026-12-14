import { memo, type ReactNode } from 'react'
import { View } from 'react-native'

import Text from '@/components/common/Text'
import { useSheetPalette } from '@/components/common/menu/sheetKit'

interface Props {
  label?: string
  value?: string
  active?: boolean
  right?: ReactNode
  full?: boolean
  last?: boolean
}

export default memo(({ label, value, active = false, right }: Props) => {
  const { s, palette } = useSheetPalette()

  return (
    <View
      style={{
        minHeight: s(46),
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: s(14),
        gap: s(8),
      }}
    >
      {label ? (
        <Text
          size={14}
          color={active ? palette.accent : palette.fg}
          numberOfLines={1}
          style={{ flexShrink: 1, fontWeight: active ? '600' : '400' }}
        >
          {label}
        </Text>
      ) : null}
      <View style={{ flexGrow: 1, minWidth: s(6) }} />
      {value ? (
        <Text size={12} color={active ? palette.accent : palette.fg2} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {right}
    </View>
  )
})
