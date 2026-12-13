import { memo, type ReactNode } from 'react'
import { View } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useMenuMetrics } from './menuTokens'

interface Props {
  label?: string
  labelEn?: string
  children?: ReactNode
}

export default memo(({ label, labelEn, children }: Props) => {
  const theme = useTheme()
  const { s } = useMenuMetrics()

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: s(7),
        paddingHorizontal: s(12),
        paddingTop: s(10),
        paddingBottom: s(6),
      }}
    >
      <View style={{ flex: 1, height: 1, backgroundColor: theme['c-border-background'] }} />
      <Text size={10} color={theme['c-font-label']} style={{ fontWeight: '700' }}>
        {label ?? children}
      </Text>
      {labelEn ? (
        <Text size={8} color={theme['c-font-label']} style={{ fontFamily: 'monospace' }}>
          {labelEn}
        </Text>
      ) : null}
    </View>
  )
})
