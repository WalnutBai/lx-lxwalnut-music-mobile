import { memo, type ComponentProps } from 'react'
import { Text, type TextProps as _TextProps, StyleSheet, Animated, type ColorValue, type TextStyle } from 'react-native'
import { useTextShadow, useTheme } from '@/store/theme/hook'
import { setSpText } from '@/utils/pixelRatio'
import { useAnimateColor } from '@/utils/hooks/useAnimateColor'
import { DEFAULT_DURATION, useAnimateNumber } from '@/utils/hooks/useAnimateNumber'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
// import { AppColors } from '@/theme'

export interface TextProps extends _TextProps {
  /**
   * 字体大小
   */
  size?: number
  /**
   * 字体颜色
   */
  color?: ColorValue
}

// const warpText = <P extends TextProps>(Component: ComponentType<TextProps>) => {
//   return ({ style, size = 15, color, children, ...props }: P) => {
//     const theme = useTheme()
//     return (
//       <Component
//         style={StyleSheet.compose({ fontFamily: 'System', fontSize: setSpText(size), color: color ?? theme['c-font'] }, style)}
//         {...props}
//       >{children}</Component>
//     )
//   }
// }

// 主题自定义字体：当前激活主题带字体引用（extInfo['font-family']）时，
// 全局 Text 统一应用已注册的字体；未带则返回 undefined 保持系统默认字体。
// 主题切换时 useTheme 自动更新，字体随主题切换。
const useCustomFontFamily = (): string | undefined => {
  const theme = useTheme()
  return theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined
}

export default memo(({ style, size = 15, color, children, ...props }: TextProps) => {
  const theme = useTheme()
  const textShadow = useTextShadow()
  const customFontFamily = useCustomFontFamily()
  style = StyleSheet.compose(textShadow ? {
    ...(customFontFamily ? { fontFamily: customFontFamily } : null),
    textShadowColor: theme['c-primary-dark-300-alpha-800'],
    textShadowOffset: { width: 0.2, height: 0.2 },
    textShadowRadius: 2,
    fontSize: setSpText(size),
    color: color ?? theme['c-font'],
  } : {
    ...(customFontFamily ? { fontFamily: customFontFamily } : null),
    fontSize: setSpText(size),
    color: color ?? theme['c-font'],
  }, style)

  return (
    <Text
      style={style}
      {...props}
    >{children}</Text>
  )
})

export interface AnimatedTextProps extends _AnimatedTextProps {
  /**
   * 字体大小
   */
  size?: number
  /**
   * 字体颜色
   */
  color?: ColorValue
}
export const AnimatedText = ({ style, size = 15, color, children, ...props }: AnimatedTextProps) => {
  const theme = useTheme()
  const textShadow = useTextShadow()
  const customFontFamily = useCustomFontFamily()
  style = StyleSheet.compose(textShadow ? {
    ...(customFontFamily ? { fontFamily: customFontFamily } : null),
    textShadowColor: theme['c-primary-dark-300-alpha-800'],
    textShadowOffset: { width: 0.2, height: 0.2 },
    textShadowRadius: 2,
    fontSize: setSpText(size),
    color: color ?? theme['c-font'],
  } : {
    ...(customFontFamily ? { fontFamily: customFontFamily } : null),
    fontSize: setSpText(size),
    color: color ?? theme['c-font'],
  }, style as TextStyle)

  return <Animated.Text style={style} {...props}>{children}</Animated.Text>
}


type _AnimatedTextProps = ComponentProps<(typeof Animated)['Text']>
export interface AnimatedColorTextProps extends _AnimatedTextProps {
  /**
   * 字体大小
   */
  size?: number
  /**
   * 字体颜色
   */
  color?: string
  /**
   * 字体透明度
   */
  opacity?: number
  /**
   * 是否启用颜色/透明度过渡动画。非播放行传 false 跳过动画，减少 JS 线程开销。
   */
  animate?: boolean
}
export const AnimatedColorText = ({ style, size = 15, opacity: _opacity, color: _color, animate = true, children, ...props }: AnimatedColorTextProps) => {
  const theme = useTheme()
  const textShadow = useTextShadow()
  const customFontFamily = useCustomFontFamily()

  // 始终调用两个 hooks（React 规则要求 hooks 数量恒定），通过 enabled 参数控制是否动画
  const [animColor] = useAnimateColor(_color ?? theme['c-font'], animate)
  const [animOpacity] = useAnimateNumber(_opacity ?? 1, DEFAULT_DURATION, false, animate)

  style = StyleSheet.compose(textShadow ? {
    ...(customFontFamily ? { fontFamily: customFontFamily } : null),
    textShadowColor: theme['c-primary-dark-300-alpha-800'],
    textShadowOffset: { width: 0.2, height: 0.2 },
    textShadowRadius: 2,
    fontSize: setSpText(size),
    color: animColor as unknown as ColorValue,
    opacity: animOpacity,
  } : {
    ...(customFontFamily ? { fontFamily: customFontFamily } : null),
    fontSize: setSpText(size),
    color: animColor as unknown as ColorValue,
    opacity: animOpacity,
  }, style as TextStyle)

  return <Animated.Text style={style} {...props}>{children}</Animated.Text>
}
