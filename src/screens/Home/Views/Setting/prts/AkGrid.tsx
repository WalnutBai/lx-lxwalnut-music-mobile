import { Children, memo, type ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { useAk } from './useAk'

const CELL_H = 48

interface Props {
  children?: ReactNode
  style?: StyleProp<ViewStyle>
}

export const AkGrid = memo(({ children, style }: Props) => {
  const { ak, s } = useAk()
  const items = Children.toArray(children)
  const filled = items.length % 2 === 0

  return (
    <View
      style={[
        {
          flexDirection: 'row',
          flexWrap: 'wrap',
          borderLeftWidth: StyleSheet.hairlineWidth,
          borderLeftColor: ak.border,
        },
        style,
      ]}
    >
      {items}
      {filled ? null : (
        <View
          style={{
            width: '50%',
            height: s(CELL_H),
            borderLeftWidth: StyleSheet.hairlineWidth,
            borderLeftColor: ak.border,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: ak.border,
          }}
        />
      )}
    </View>
  )
})

export default AkGrid
