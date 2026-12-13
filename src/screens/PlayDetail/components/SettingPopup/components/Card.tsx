import { memo, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { useTheme } from '@/store/theme/hook'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  children?: ReactNode
  style?: object
}

export default memo(({ children, style }: Props) => {
  const theme = useTheme()
  const { s } = useAk()

  return (
    <View
      style={[
        {
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme['c-border-background'],
          padding: s(10),
          marginBottom: s(10),
        },
        style,
      ]}
    >
      {children}
    </View>
  )
})
