import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  index?: string
  title: string
  en?: string
  count?: string
  last?: boolean
}

export default memo(({ index, title, en, count, last = false }: Props) => {
  const { ak, s } = useAk()

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(8),
        paddingTop: s(12),
        paddingBottom: s(6),
        marginBottom: last ? 0 : s(2),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: ak.borderSubtle,
      }}
    >
      {index ? (
        <Text size={9} color={ak.fgSubtle} style={{ fontFamily: 'monospace', fontWeight: '700' }}>
          {index}
        </Text>
      ) : null}
      <Text size={12} color={ak.fgSecondary} numberOfLines={1} style={{ fontWeight: '800' }}>
        {title}
      </Text>
      {en ? (
        <Text size={8} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
          {en}
        </Text>
      ) : null}
      <View style={{ flex: 1 }} />
      {count ? (
        <Text size={9} color={ak.fgSubtle} style={{ fontFamily: 'monospace' }}>
          {count}
        </Text>
      ) : null}
    </View>
  )
})
