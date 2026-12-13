import { memo } from 'react'
import { View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../../prts/useAk'

interface Props {
  title: string
  titleEn?: string
  count?: string
}

export default memo(({ title, titleEn, count }: Props) => {
  const { ak, s } = useAk()

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(7),
        paddingTop: s(12),
        paddingBottom: s(6),
        paddingHorizontal: s(2),
      }}
    >
      <Text size={10.5} color={ak.fgSecondary} numberOfLines={1} style={{ fontWeight: '800' }}>
        {title}
      </Text>
      {titleEn ? (
        <Text size={8} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
          {titleEn}
        </Text>
      ) : null}
      <View style={{ flex: 1, height: 1, backgroundColor: ak.borderSubtle }} />
      {count ? (
        <Text size={9} color={ak.fgSubtle} style={{ fontFamily: 'monospace' }}>
          {count}
        </Text>
      ) : null}
    </View>
  )
})
