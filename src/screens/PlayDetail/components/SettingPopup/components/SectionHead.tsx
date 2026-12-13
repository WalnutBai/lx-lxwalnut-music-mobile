import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  index?: string
  title: string
  count?: string
  last?: boolean
}

export default memo(({ index, title, count, last = false }: Props) => {
  const { ak, s } = useAk()

  return (
    <View
      style={{
        height: s(24),
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(8),
        marginTop: s(10),
        marginBottom: s(6),
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: ak.borderSubtle,
      }}
    >
      {index ? (
        <Text
          size={9}
          color={ak.fgSubtle}
          numberOfLines={1}
          style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(9) * 0.1 }}
        >
          {index}
        </Text>
      ) : null}
      <Text size={12} color={ak.fg} numberOfLines={1} style={{ fontWeight: '800' }}>
        {title}
      </Text>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
      {count ? (
        <Text
          size={9}
          color={ak.fgSubtle}
          numberOfLines={1}
          style={{ fontFamily: 'monospace', fontWeight: '700' }}
        >
          {count}
        </Text>
      ) : null}
    </View>
  )
})
