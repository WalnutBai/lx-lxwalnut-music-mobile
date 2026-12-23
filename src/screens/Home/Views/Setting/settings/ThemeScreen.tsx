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
import SearchTipOpacity from './Theme/SearchTipOpacity'
import HideNavigationBar from './Basic/HideNavigationBar'
import ImmersiveFullscreen from './Basic/ImmersiveFullscreen'

export default memo(() => {
  const t = useI18n()
  const isFlatPage = useContext(SectionFlatContext)

  return (
    <Section title={t('setting_theme')} showTitle={!isFlatPage}>
      <Theme />
      <HideNavigationBar />
      <ImmersiveFullscreen />
      <IsDarkTheme />
      <IsFontShadow />
      <IsLandscapeStretch />
      <IsDynamicBg />
      <IsDynamicBgGlobal />
      <IsAutoTheme />
      <CustomBg />
      <BottomPlayerOpacity />
      <BottomPlayerRadius />
      <SearchTipOpacity />
    </Section>
  )
})
