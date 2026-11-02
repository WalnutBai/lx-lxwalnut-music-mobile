import { StyleSheet, type StyleProp, type TextStyle } from 'react-native'
import Text, { type TextProps } from '@/components/common/Text'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft, setSpText } from '@/utils/pixelRatio'

export default ({ style, size = 15, ...rest }: TextProps) => {
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  return (
    <Text
      {...rest}
      size={size}
      style={
        StyleSheet.compose(
          { fontSize: Math.round(setSpText(size) * k) },
          style
        ) as StyleProp<TextStyle>
      }
    />
  )
}
