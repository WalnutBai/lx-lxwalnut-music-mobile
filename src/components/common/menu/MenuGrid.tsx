import { memo, type ReactNode } from 'react'
import { View } from 'react-native'

import { safeChildren } from '@/utils/safeChildren'
import { useMenuMetrics } from './menuTokens'

export default memo(({ children }: { children?: ReactNode }) => {
  const { s } = useMenuMetrics()
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(8), paddingHorizontal: s(12) }}>
      {safeChildren(children)}
    </View>
  )
})
