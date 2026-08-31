import type { ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { createStyle } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'

interface Props {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  contentStyle?: StyleProp<ViewStyle>
}

const adjustColorOpacity = (color: string, opacity: number) => {
  const rgbaMatch = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/)
  if (rgbaMatch) {
    return `rgba(${rgbaMatch[1]}, ${rgbaMatch[2]}, ${rgbaMatch[3]}, ${opacity / 100})`
  }
  const rgbMatch = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/)
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${opacity / 100})`
  }

  const hexMatch = color.match(/#([0-9a-fA-F]{6})/)
  if (hexMatch) {
    const value = hexMatch[1]
    return `rgba(${parseInt(value.slice(0, 2), 16)}, ${parseInt(value.slice(2, 4), 16)}, ${parseInt(value.slice(4, 6), 16)}, ${opacity / 100})`
  }

  const hexMatch3 = color.match(/#([0-9a-fA-F]{3})/)
  if (hexMatch3) {
    const value = hexMatch3[1]
    return `rgba(${parseInt(value[0] + value[0], 16)}, ${parseInt(value[1] + value[1], 16)}, ${parseInt(value[2] + value[2], 16)}, ${opacity / 100})`
  }

  return color
}

export default ({ children, style, contentStyle }: Props) => {
  const theme = useTheme()
  const sectionOpacity = useSettingValue('theme.sectionOpacity')

  return (
    <View style={[styles.container, style]}>
      <View
        style={[
          styles.content,
          { backgroundColor: adjustColorOpacity(theme['c-main-background'], sectionOpacity) },
          contentStyle,
        ]}
      >
        {children}
      </View>
    </View>
  )
}

const styles = createStyle({
  container: { marginBottom: scaleSizeH(12) },
  content: {
    borderRadius: scaleSizeH(16),
    paddingHorizontal: scaleSizeH(12),
    paddingVertical: scaleSizeH(14),
    shadowColor: 'rgba(0, 0, 0, 0.15)',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    overflow: 'hidden',
  },
})
