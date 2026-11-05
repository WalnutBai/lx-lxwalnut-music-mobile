import { memo, useContext } from 'react'
import Section, { SectionFlatContext } from '../components/Section'
import { useI18n } from '@/lang/i18n'
import Theme from './Theme/Theme'
import IsAutoTheme from './Theme/IsAutoTheme'
import IsDarkTheme from './Theme/IsDarkTheme'
import IsDynamicBg from './Theme/IsDynamicBg'
import IsDynamicBgGlobal from './Theme/IsDynamicBgGlobal'
import IsLandscapeStretch from './Theme/IsLandscapeStretch'
import IsFontShadow from './Theme/IsFontShadow'
import CustomBg from './Theme/CustomBg'
import BottomPlayerOpacity from './Theme/BottomPlayerOpacity'
import BottomPlayerRadius from './Theme/BottomPlayerRadius'
import HideNavigationBar from './Basic/HideNavigationBar'

export default memo(() => {
  const t = useI18n()
  const isFlatPage = useContext(SectionFlatContext)

  return (
    <Section title={t('setting_theme')} showTitle={!isFlatPage}>
      <Theme />
      <HideNavigationBar />
      <IsDarkTheme />
      <IsFontShadow />
      <IsLandscapeStretch />
      <IsDynamicBg />
      {/*
        2026-11-03 用户：「背景风格这一层全删，界面默认完全跟随全局配置」。
        播放详情页不再有独立的模糊/渐变档位，模糊度与不透明度统一取主题值。
      */}
      <IsDynamicBgGlobal />
      <IsAutoTheme />
      <CustomBg />
      <BottomPlayerOpacity />
      <BottomPlayerRadius />
    </Section>
  )
})
