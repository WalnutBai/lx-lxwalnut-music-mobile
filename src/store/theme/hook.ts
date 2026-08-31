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

/** 侧边栏跟随全局开启，且当前使用用户导入/创建的主题。 */
export const useSidebarFollowCustomTheme = () => {
  const theme = useTheme()
  const followGlobal = useSettingValue('theme.sidebarFollowGlobal')
  return isCustomThemeId(theme.id) && followGlobal
}

/**
 * 侧边栏字体色：跟随全局且使用自定义主题时采用主题字体色。
 * 动态背景只覆盖图片来源，不改变主题定义的字体色。
 */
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
