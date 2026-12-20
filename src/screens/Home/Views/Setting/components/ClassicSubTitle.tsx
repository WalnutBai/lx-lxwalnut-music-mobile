import { memo, type ReactNode } from 'react'
import { View } from 'react-native'

import Text from '@/components/common/Text'
import { useAk } from '../prts/useAk'

interface Props {
  title: string
  children?: ReactNode | ReactNode[]
}

export default memo(({ title, children }: Props) => {
  const { ak, s } = useAk()

  return (
    <View style={{ marginTop: s(4), marginBottom: s(2), paddingHorizontal: s(12) }}>
      <Text
        size={15}
        color={ak.fg}
        numberOfLines={1}
        style={{ fontWeight: '500', marginBottom: s(2) }}
      >
        {title}
      </Text>
      {children}
    </View>
  )
})
