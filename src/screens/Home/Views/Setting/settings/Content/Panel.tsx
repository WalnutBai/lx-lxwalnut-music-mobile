import { memo, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { useAk } from '../../prts/useAk'

interface Props {
  children?: ReactNode
  last?: boolean
  style?: object
}

export default memo(({ children, last = false }: Props) => {
  const { ak, s } = useAk()
  return (
    <View
      style={{
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: ak.border,
        backgroundColor: ak.tile,
        marginBottom: last ? 0 : s(10),
        overflow: 'hidden',
      }}
    >
      {children}
    </View>
  )
})
