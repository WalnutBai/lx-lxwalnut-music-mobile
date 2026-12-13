import { memo } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { useAk } from './useAk'

interface Props {
  size?: number
  gap?: number
  opacity?: number
  style?: StyleProp<ViewStyle>
}

export default memo(({ size = 6, gap = 6, opacity = 0.1, style }: Props) => {
  const { ak, s } = useAk()
  const cell = s(size)
  const stride = cell + s(gap)
  const cols = 24
  const rows = 8

  return (
    <View
      pointerEvents="none"
      style={[{ flexDirection: 'column', opacity }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      {Array.from({ length: rows }, (_, r) => (
        <View key={r} style={{ flexDirection: 'row', marginBottom: s(gap) }}>
          {Array.from({ length: cols }, (_, c) => (
            <View
              key={c}
              style={{
                width: cell,
                height: cell,
                marginRight: s(gap),
                backgroundColor: ak.accent,
                opacity: 0.5,
              }}
            />
          ))}
        </View>
      ))}
    </View>
  )
})
