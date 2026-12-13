import { memo, type ReactNode } from 'react'
import { View } from 'react-native'

import { safeChildren } from '@/utils/safeChildren'
import { useMenuMetrics } from './menuTokens'

export default memo(({ children }: { children?: ReactNode }) => {
  const { s, tokens } = useMenuMetrics()
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        paddingHorizontal: s(tokens.cellPadX),
      }}
    >
      {safeChildren(children)}
    </View>
  )
})
