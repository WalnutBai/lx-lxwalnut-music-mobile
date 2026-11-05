import { createIconSetFromIcoMoon } from 'react-native-vector-icons'
import icoMoonConfig from '@/resources/fonts/selection.json'
import { scaleSizeW } from '@/utils/pixelRatio'
import { memo, type ComponentProps } from 'react'
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { useTextShadow, useTheme } from '@/store/theme/hook'
import UpstreamIcon, { type UpstreamIconName } from './UpstreamIcon'

const IcoMoon = createIconSetFromIcoMoon(icoMoonConfig)

// https://oblador.github.io/react-native-vector-icons/

type IconType = ReturnType<typeof createIconSetFromIcoMoon>

interface IconProps extends Omit<ComponentProps<IconType>, 'style'> {
  style?: StyleProp<TextStyle>
  rawSize?: number
}

const UPSTREAM_ICON_MAP: Partial<Record<string, UpstreamIconName>> = {
  setting: 'cog-8-tooth',
  javascript: 'javascript',
  'download-2': 'arrow-down-tray',

  'sort-outline': 'sort-outline',
  // 2026-11-05 用户选定：全软件「删除/移除」统一上游垃圾桶（IcoMoon 字体里没有 trash-outline）
  'trash-outline': 'trash-outline',
}

export const Icon = memo(({ size = 15, rawSize, color, style, ...props }: IconProps) => {
  const theme = useTheme()
  const textShadow = useTextShadow()
  const iconColor = color ?? theme['c-font']
  const upstreamName = UPSTREAM_ICON_MAP[props.name as string]
  if (upstreamName) {
    return (
      <UpstreamIcon
        name={upstreamName}
        size={rawSize ?? scaleSizeW(size)}
        color={iconColor as string}
        style={style as StyleProp<ViewStyle>}
      />
    )
  }

  const newStyle = textShadow
    ? StyleSheet.compose(
        {
          textShadowColor: theme['c-primary-dark-300-alpha-800'],
          textShadowOffset: { width: 0.2, height: 0.2 },
          textShadowRadius: 2,
        },
        style
      )
    : style
  return (
    <IcoMoon
      size={rawSize ?? scaleSizeW(size)}
      color={iconColor}
      // @ts-expect-error
      style={newStyle}
      {...props}
    />
  )
})

export {}
