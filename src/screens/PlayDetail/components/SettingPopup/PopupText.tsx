import { StyleSheet, type StyleProp, type TextStyle } from 'react-native'
import Text, { type TextProps } from '@/components/common/Text'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft, setSpText } from '@/utils/pixelRatio'

/**
 * 播放详情设置弹窗专用文字组件。
 *
 * 背景：通用 Text 的字号走 setSpText（1.3 封顶），大屏上远小于弹窗卡片
 * （卡片走 ×页系数），出现「卡片巨大、文字巨小」的比例失衡。
 * 这里在 setSpText 基础上再乘同一个阻尼页系数（getPageScaleSoft），
 * 使文字与卡片同步放大，比例与手机一致。
 * 手机（≤869dp 宽）系数恒为 1，逐像素与原 Text 一致。
 */
export default ({ style, size = 15, ...rest }: TextProps) => {
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  return (
    <Text
      {...rest}
      size={size}
      style={StyleSheet.compose(
        { fontSize: Math.round(setSpText(size) * k) },
        style
      ) as StyleProp<TextStyle>}
    />
  )
}
