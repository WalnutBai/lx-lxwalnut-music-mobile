import themeActions from '@/store/theme/action'
import { getTheme } from '@/theme/themes'
import { updateSetting } from './common'
import themeState from '@/store/theme/state'
import { applyThemeFont } from './theme/font'

export const setShouldUseDarkColors = (shouldUseDarkColors: boolean) => {
  themeActions.setShouldUseDarkColors(shouldUseDarkColors)
}

export const applyTheme = async (theme: LX.Theme) => {
  // ⚠️ 必须先注册主题字体，再应用主题：Text 在 theme 更新时立即重渲染并携带 fontFamily，
  // 若字体此时尚未注册到原生字体管理器，会静默回退系统字体，且之后不再重渲染。
  // 先 await 注册完成再 setTheme，保证 Text 渲染时字体已可用。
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
