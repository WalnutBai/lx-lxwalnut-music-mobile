import { memo } from 'react'

import Section from '../../components/Section'
import Language from './Language'
import FontSize from './FontSize'
import ShareType from './ShareType'
import IsAlwaysKeepStatusbarHeight from './IsAlwaysKeepStatusbarHeight'
import IsUseSystemFileSelector from './IsUseSystemFileSelector'
import IsStartupAutoPlay from './IsStartupAutoPlay'
import IsStartupPushPlayDetailScreen from './IsStartupPushPlayDetailScreen'
import IsHomePageScroll from './IsHomePageScroll'
import LandscapeMode from './LandscapeMode'
import DrawerLayoutPosition from './DrawerLayoutPosition'
import SidebarPerf from './SidebarPerf'
import HomeTopActions from './HomeTopActions'
import HomeWallpaper from './HomeWallpaper'
import HomeHiddenPlatforms from './HomeHiddenPlatforms'
import { useI18n } from '@/lang/i18n'
import NavMenu from '@/screens/Home/Views/Setting/settings/Basic/NavMenu.tsx'

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <Section title={t('setting_basic')} sectionId="setting_basic">
        <IsAlwaysKeepStatusbarHeight />
        <IsUseSystemFileSelector />
        <IsStartupAutoPlay />
        <IsStartupPushPlayDetailScreen />
        <IsHomePageScroll />
        <Language />
        <ShareType />
        <LandscapeMode />
        <DrawerLayoutPosition />
        <SidebarPerf />
        <HomeTopActions />
        <HomeWallpaper />
        <HomeHiddenPlatforms />
        <FontSize />
      </Section>
      <Section title={t('setting_basic_nav_menu')} sectionId="setting_basic_nav_menu">
        <NavMenu />
      </Section>
    </>
  )
})
