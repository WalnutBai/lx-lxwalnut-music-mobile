import { useContext, useEffect, useMemo, useState } from 'react'
import { ThemeContext } from './state'
import settingState from '@/store/setting/state'
import { useSettingValue } from '@/store/setting/hook'

// export const useSetting = () => {
//   const [setting, updateSetting] = useState(state.setting)

//   useEffect(() => {
//     const handleUpdate = () => {
//       updateSetting(state.setting)
//     }
//     global.state_event.on('configUpdated', handleUpdate)
//     return () => {
//       global.state_event.off('configUpdated', handleUpdate)
//     }
//   }, [])

//   return setting
// }

// export const useSettingValue = <T extends keyof LX.AppSetting>(key: T): LX.AppSetting[T] => {
//   const [value, update] = useState(state.setting[key])

//   useEffect(() => {
//     const handleUpdate = (keys: Array<keyof LX.AppSetting>) => {
//       if (!keys.includes(key)) return
//       update(state.setting[key])
//     }
//     global.state_event.on('configUpdated', handleUpdate)
//     return () => {
//       global.state_event.off('configUpdated', handleUpdate)
//     }
//   }, [key])

//   return value
// }

export const useTheme = () => useContext(ThemeContext)

const GLASS_SURFACE_ALPHA = 0.4

const parseRgbParts = (color: string): [number, number, number] | null => {
  const c = (color || '').trim()
  const hex8 = /^#([0-9a-f]{8})$/i.exec(c)
  if (hex8) {
    const h = hex8[1]
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  }
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, (x) => x + x) : hex[1]
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  }
  const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(c)
  if (rgb) return [Math.round(+rgb[1]), Math.round(+rgb[2]), Math.round(+rgb[3])]
  return null
}

const isDarkColor = (color: string | undefined): boolean | null => {
  const rgb = color ? parseRgbParts(color) : null
  if (!rgb) return null
  return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] < 128
}

export const useSurface = () => {
  const theme = useTheme()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const bgImage = theme['bg-image']
  const bgImageLandscape = theme['bg-image-landscape']
  const hasWallpaper =
    Boolean(customBgPicPath) || typeof bgImage === 'string' || typeof bgImageLandscape === 'string'

  return useMemo(() => {
    const surfaceIsExplicit = theme['c-surface-explicit'] === '1'
    if (hasWallpaper && !surfaceIsExplicit) {
      const darkBase =
        isDarkColor(theme['c-root-background']) ??
        isDarkColor(theme['c-content-background']) ??
        theme.isDark
      const veil = darkBase ? '0, 0, 0' : '255, 255, 255'
      return {
        surface: `rgba(${veil}, ${GLASS_SURFACE_ALPHA})`,
        elevated: `rgba(${veil}, ${Math.min(1, GLASS_SURFACE_ALPHA + 0.15)})`,
        border: theme['c-surface-border'],
        glass: true,
      }
    }
    return {
      surface: theme['c-surface'],
      elevated: theme['c-surface-elevated'],
      border: theme['c-surface-border'],
      glass: hasWallpaper,
    }
  }, [theme, hasWallpaper])
}

const isCustomThemeId = (id: string) => id.startsWith('user_theme_')

export const useSidebarFollowCustomTheme = () => {
  const theme = useTheme()
  return isCustomThemeId(theme.id)
}

export const useSidebarFontColor = () => {
  const theme = useTheme()
  const useCustomTheme = useSidebarFollowCustomTheme()
  return useCustomTheme ? theme['c-1000'] : theme['c-font-label']
}

export const useTextShadow = () => {
  const [value, update] = useState(settingState.setting['theme.fontShadow'])

  useEffect(() => {
    const handleUpdate = (keys: Array<keyof LX.AppSetting>, setting: Partial<LX.AppSetting>) => {
      if (!keys.includes('theme.fontShadow')) return
      requestAnimationFrame(() => {
        update(setting['theme.fontShadow']!)
      })
    }
    global.state_event.on('configUpdated', handleUpdate)
    return () => {
      global.state_event.off('configUpdated', handleUpdate)
    }
  }, [])

  return value
}
