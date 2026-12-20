import { Children, memo, type ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useAk } from './useAk'

const CELL_H = 48

interface Props {
  children?: ReactNode
  style?: StyleProp<ViewStyle>
  compact?: boolean
}

export const AkGrid = memo(({ children, style, compact = false }: Props) => {
  const { ak, s } = useAk()
  const items = Children.toArray(children)
  const filled = items.length % 2 === 0
  const cellH = s(compact ? 34 : CELL_H)

  return (
    <View
      style={[
        {
          flexDirection: 'row',
          flexWrap: 'wrap',
        },
        style,
      ]}
    >
      {items}
      {filled ? null : <View style={{ width: '50%', height: cellH }} />}
    </View>
  )
})

export default AkGrid
