import { memo, type ComponentProps } from 'react'
import {
  Text,
  type TextProps as _TextProps,
  StyleSheet,
  Animated,
  type ColorValue,
  type TextStyle,
} from 'react-native'
import { useTextShadow, useTheme } from '@/store/theme/hook'
import { setSpText } from '@/utils/pixelRatio'
import { useAnimateColor } from '@/utils/hooks/useAnimateColor'
import { DEFAULT_DURATION, useAnimateNumber } from '@/utils/hooks/useAnimateNumber'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'
import { useLocale } from '@/lang/i18n'
import { localizeZhTw } from '@/lang/zhTw'
// import { AppColors } from '@/theme'

const localizeNode = (node: any): any => {
  if (typeof node === 'string') return localizeZhTw(node)
  if (Array.isArray(node)) return node.map(localizeNode)
  return node
}

export interface TextProps extends _TextProps {
  size?: number
  color?: ColorValue
}

const useCustomFontFamily = (): string | undefined => {
  const theme = useTheme()
  return theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined
}

export default memo(({ style, size = 15, color, children, ...props }: TextProps) => {
  useLocale()
  const content = localizeNode(children)
  const theme = useTheme()
  const textShadow = useTextShadow()
  const customFontFamily = useCustomFontFamily()
  style = StyleSheet.compose(
    textShadow
      ? {
          ...(customFontFamily ? { fontFamily: customFontFamily } : null),
          textShadowColor: theme['c-primary-dark-300-alpha-800'],
          textShadowOffset: { width: 0.2, height: 0.2 },
          textShadowRadius: 2,
          fontSize: setSpText(size),
          color: color ?? theme['c-font'],
        }
      : {
          ...(customFontFamily ? { fontFamily: customFontFamily } : null),
          fontSize: setSpText(size),
          color: color ?? theme['c-font'],
        },
    style
  )

  return (
    <Text style={style} {...props}>
      {content}
    </Text>
  )
})

interface AnimatedTextProps extends _AnimatedTextProps {
  size?: number
  color?: ColorValue
}

type _AnimatedTextProps = ComponentProps<(typeof Animated)['Text']>
interface AnimatedColorTextProps extends _AnimatedTextProps {
  size?: number
  color?: string
  opacity?: number
  animate?: boolean
}
export const AnimatedColorText = ({
  style,
  size = 15,
  opacity: _opacity,
  color: _color,
  animate = true,
  children,
  ...props
}: AnimatedColorTextProps) => {
  useLocale()
  const content = localizeNode(children)
  const theme = useTheme()
  const textShadow = useTextShadow()
  const customFontFamily = useCustomFontFamily()

  const [animColor] = useAnimateColor(_color ?? theme['c-font'], animate)
  const [animOpacity] = useAnimateNumber(_opacity ?? 1, DEFAULT_DURATION, false, animate)

  style = StyleSheet.compose(
    textShadow
      ? {
          ...(customFontFamily ? { fontFamily: customFontFamily } : null),
          textShadowColor: theme['c-primary-dark-300-alpha-800'],
          textShadowOffset: { width: 0.2, height: 0.2 },
          textShadowRadius: 2,
          fontSize: setSpText(size),
          color: animColor as unknown as ColorValue,
          opacity: animOpacity,
        }
      : {
          ...(customFontFamily ? { fontFamily: customFontFamily } : null),
          fontSize: setSpText(size),
          color: animColor as unknown as ColorValue,
          opacity: animOpacity,
        },
    style as TextStyle
  )

  return (
    <Animated.Text style={style} {...props}>
      {content}
    </Animated.Text>
  )
}
