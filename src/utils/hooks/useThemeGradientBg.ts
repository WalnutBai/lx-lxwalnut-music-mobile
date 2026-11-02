import { Image, type ImageSourcePropType } from 'react-native'

import { useSettingValue } from '@/store/setting/hook'
import { useSidebarFollowCustomTheme, useTheme } from '@/store/theme/hook'
import useWindowSize from './useWindowSize'

export const resolveThemeBgUri = (bg?: ImageSourcePropType | null): string | null => {
  if (!bg) return null
  if (typeof bg === 'number') return Image.resolveAssetSource(bg)?.uri ?? null
  if (typeof bg === 'string') return bg || null
  if (typeof bg === 'object' && 'uri' in bg && typeof bg.uri === 'string') return bg.uri
  return null
}

export const useThemeGradientBg = (): string | null => {
  const enabled = useSettingValue('theme.gradientBg')
  const isCustomTheme = useSidebarFollowCustomTheme()
  const theme = useTheme()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const { width, height } = useWindowSize()
  const isLandscape = width > height
  const portraitBg = theme['bg-image']
  const landscapeBg = theme['bg-image-landscape']
  const themeBg = isLandscape ? landscapeBg || portraitBg : portraitBg || landscapeBg
  const pic = customBgPicPath || resolveThemeBgUri(themeBg)
  return enabled && isCustomTheme && pic ? pic : null
}
