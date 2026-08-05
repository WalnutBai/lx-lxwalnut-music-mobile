import { useContext, useEffect, useState } from 'react'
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

// 自定义主题判定：所有用户创建/导入的主题 id 都以 user_theme_ 开头（预设 16 个不是）
const isCustomThemeId = (id: string) => id.startsWith('user_theme_')

/**
 * 侧边栏是否启用「自定义主题效果」（主题背景图 + 字体色）：
 * 仅当激活主题是自定义主题 且 设置开关 theme.sidebarFollowCustomTheme 开启时返回 true。
 */
export const useSidebarFollowCustomTheme = () => {
  const theme = useTheme()
  const isFollow = useSettingValue('theme.sidebarFollowCustomTheme')
  return isCustomThemeId(theme.id) && !!isFollow
}

/**
 * 侧边栏字体色：启用自定义主题效果时用主题「字体色」(c-1000)，否则默认标签色(c-font-label)。
 */
export const useSidebarFontColor = () => {
  const theme = useTheme()
  const isCustomTheme = useSidebarFollowCustomTheme()
  return isCustomTheme ? theme['c-1000'] : theme['c-font-label']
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
