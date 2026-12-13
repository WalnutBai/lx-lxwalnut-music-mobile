import { memo } from 'react'

import { View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../prts/useAk'
import { AK_SHAPE } from '../prts/tokens'

interface Props {
  title: string
  titleEn?: string
  right?: React.ReactNode
}

export default memo(({ title, titleEn, right }: Props) => {
  const { ak, s } = useAk()

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        borderLeftWidth: s(AK_SHAPE.bar),
        borderLeftColor: ak.accent,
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
        {titleEn ? (
          <Text
            size={10}
            color={ak.fgMuted}
            numberOfLines={1}
            style={{
              marginTop: s(2),
              letterSpacing: s(10) * 0.14,
              textTransform: 'uppercase',
              fontWeight: '700',
            }}
          >
            {titleEn}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  )
})
