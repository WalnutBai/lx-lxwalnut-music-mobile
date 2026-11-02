import themeActions from '@/store/theme/action'
import { getTheme } from '@/theme/themes'
import { updateSetting } from './common'
import themeState from '@/store/theme/state'
import { applyThemeFont } from './theme/font'

export const setShouldUseDarkColors = (shouldUseDarkColors: boolean) => {
  themeActions.setShouldUseDarkColors(shouldUseDarkColors)
}

export const applyTheme = async (theme: LX.Theme) => {
  await applyThemeFont(theme)
  themeActions.setTheme(theme)
}

export const setTheme = (id: string) => {
  updateSetting({ 'theme.id': id })
  void getTheme().then((theme) => {
    if (theme.id == themeState.theme.id && theme.isDark == themeState.theme.isDark) return
    applyTheme(theme)
  })
}
