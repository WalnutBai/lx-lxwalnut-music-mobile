import { memo } from 'react'
import Section from '../components/Section'
import { useI18n } from '@/lang/i18n'
import Theme from './Theme/Theme'
import IsAutoTheme from './Theme/IsAutoTheme'
import IsDarkTheme from './Theme/IsDarkTheme'
import IsDynamicBg from './Theme/IsDynamicBg'
import IsDynamicBgGlobal from './Theme/IsDynamicBgGlobal'
import PlayDetailBgStyle from './Theme/PlayDetailBgStyle'
import IsThemeGradientBg from './Theme/IsThemeGradientBg'
import IsLandscapeStretch from './Theme/IsLandscapeStretch'
import IsFontShadow from './Theme/IsFontShadow'
import CustomBg from './Theme/CustomBg'
import BottomPlayerOpacity from './Theme/BottomPlayerOpacity'
import BottomPlayerRadius from './Theme/BottomPlayerRadius'
import HideNavigationBar from './Basic/HideNavigationBar'

/*
  2026-11-02：本组件现在**只包含主题设置**，供侧栏「主题管理」独立页使用。
  ⚠️ 桌面歌词（`LyricDesktop`）已从这里拆出去，回到设置首页自己的分组里
  （用户明确：「我只是把主题设置单独拉出来，并不是说把歌词也带出来」）。
  别再把它加回这里。
*/
export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_theme')} sectionId="setting_theme">
      <Theme />
      <HideNavigationBar />
      <IsDarkTheme />
      <IsThemeGradientBg />
      <IsFontShadow />
      <IsLandscapeStretch />
      <IsDynamicBg />
      <PlayDetailBgStyle />
      <IsDynamicBgGlobal />
      <IsAutoTheme />
      <CustomBg />
      <BottomPlayerOpacity />
      <BottomPlayerRadius />
    </Section>
  )
})
