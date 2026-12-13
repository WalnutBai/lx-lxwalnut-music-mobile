import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useMenuMetrics } from './menuTokens'

interface Props {
  index?: number
  label?: string
  labelEn?: string
  count?: number
}

export default memo(({ index, label, labelEn, count }: Props) => {
  const { ak, s } = useMenuMetrics()

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(7),
        height: s(28),
        paddingHorizontal: s(12),
      }}
    >
      {index != null ? (
        <Text size={9} color={ak.fgSubtle} style={{ fontFamily: 'monospace', fontWeight: '700' }}>
          {String(index).padStart(2, '0')}
        </Text>
      ) : null}
      {label ? (
        <Text size={10.5} color={ak.fgMuted} numberOfLines={1} style={{ fontWeight: '700' }}>
          {label}
        </Text>
      ) : null}
      {labelEn ? (
        <Text size={8} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
          {labelEn}
        </Text>
      ) : null}
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: ak.borderSubtle }} />
      {count != null ? (
        <Text size={9} color={ak.fgSubtle} style={{ fontFamily: 'monospace' }}>
          {String(count).padStart(2, '0')}
        </Text>
      ) : null}
    </View>
  )
})
