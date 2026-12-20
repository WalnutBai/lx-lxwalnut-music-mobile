import { memo } from 'react'

import { View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../prts/useAk'

interface Props {
  title: string
  titleEn?: string
  right?: React.ReactNode
}

export default memo(({ title, right }: Props) => {
  const { ak, s } = useAk()

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: s(10),
        paddingRight: s(12),
        marginTop: s(16),
        marginBottom: s(8),
      }}
    >
      <View style={{ flex: 1 }}>
        <Text
          size={15}
          color={ak.fg}
          numberOfLines={1}
          style={{ fontWeight: '800', letterSpacing: s(15) * 0.01 }}
        >
          {title}
        </Text>
      </View>
      {right}
    </View>
  )
})
