import { memo } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'

import Text from '@/components/common/Text'
import { useStatsTokens } from './tokens'

export interface BarItem {
  label: string
  value: number
}

interface Props {
  items: BarItem[]
  highlight?: number
  height?: number
  barWidth?: number
  style?: StyleProp<ViewStyle>
}

const MiniBars = memo(({ items, highlight = -1, height = 46, barWidth = 18, style }: Props) => {
  const { s, c } = useStatsTokens()
  const max = Math.max(...items.map((item) => item.value), 1)

  return (
    <View style={[{ flexDirection: 'row', alignItems: 'flex-end', marginTop: s(16) }, style]}>
      {items.map((item, index) => {
        const ratio = Math.max((item.value / max) * 100, item.value > 0 ? 6 : 2)
        return (
          <View key={item.label} style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
            <View
              style={{
                height: s(height),
                width: '100%',
                justifyContent: 'flex-end',
                alignItems: 'center',
              }}
            >
              <View
                style={{
                  width: s(barWidth),
                  height: `${ratio}%`,
                  minHeight: s(2),
                  borderRadius: s(4),
                  backgroundColor: index === highlight ? c.accent : c.accentMuted,
                }}
              />
            </View>
            <Text size={10.5} color={c.fg3} numberOfLines={1} style={{ marginTop: s(5) }}>
              {item.label}
            </Text>
          </View>
        )
      })}
    </View>
  )
})

export default MiniBars
