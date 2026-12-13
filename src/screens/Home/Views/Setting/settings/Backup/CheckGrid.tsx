import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../../prts/useAk'

export interface CheckGridItem {
  key: string
  label: string
  labelEn?: string
  value: boolean
  onChange: (checked: boolean) => void
}

interface Props {
  items: CheckGridItem[]
}

export default memo(({ items }: Props) => {
  const { ak, s } = useAk()

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(8), paddingBottom: s(4) }}>
      {items.map((item) => (
        <View
          key={item.key}
          style={{
            width: '48%',
            minHeight: s(38),
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: s(10),
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: item.value ? ak.accent : ak.borderSubtle,
            backgroundColor: item.value ? ak.accentSubtle : 'transparent',
          }}
        >
          <Text
            size={12}
            color={item.value ? ak.fg : ak.fgMuted}
            numberOfLines={1}
            style={{ flex: 1, fontWeight: item.value ? '700' : '400' }}
            onPress={() => item.onChange(!item.value)}
          >
            {item.label}
          </Text>
          {item.labelEn ? (
            <Text size={8} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
              {item.labelEn}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  )
})
