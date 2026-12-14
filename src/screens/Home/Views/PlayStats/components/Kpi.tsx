import { memo, type ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'

import Text from '@/components/common/Text'
import { useStatsTokens } from './tokens'

interface KpiProps {
  value: string
  label: string
  valueSize?: number
  align?: 'left' | 'center'
  style?: StyleProp<ViewStyle>
}

export const Kpi = memo(({ value, label, valueSize = 18, align = 'left', style }: KpiProps) => {
  const { s, c } = useStatsTokens()
  const centered = align === 'center'
  return (
    <View
      style={[
        { flex: 1, minWidth: 0, paddingRight: centered ? 0 : s(8), alignItems: centered ? 'center' : 'flex-start' },
        style,
      ]}
    >
      <Text
        size={valueSize}
        color={c.fg}
        numberOfLines={1}
        style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}
      >
        {value}
      </Text>
      <Text
        size={12.5}
        color={c.fg3}
        numberOfLines={1}
        style={{ marginTop: s(3), textAlign: centered ? 'center' : 'left' }}
      >
        {label}
      </Text>
    </View>
  )
})

export const KpiRow = memo(({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => {
  const { s } = useStatsTokens()
  return <View style={[{ flexDirection: 'row', marginTop: s(14) }, style]}>{children}</View>
})
