import { memo } from 'react'

import Section from '../../components/Section'
import Language from './Language'
import ShareType from './ShareType'
import IsStartupAutoPlay from './IsStartupAutoPlay'
import IsPlayDetailKeepAwake from './IsPlayDetailKeepAwake'
import IsPlayDetailNewUI from './IsPlayDetailNewUI'
import IsStartupPushPlayDetailScreen from './IsStartupPushPlayDetailScreen'
import IsAutoHidePlayBar from './IsAutoHidePlayBar'
import IsHomePageScroll from './IsHomePageScroll'
import IsUseSystemFileSelector from './IsUseSystemFileSelector'
import IsAlwaysKeepStatusbarHeight from './IsAlwaysKeepStatusbarHeight'
import LandscapeMode from './LandscapeMode'
import DrawerLayoutPosition from './DrawerLayoutPosition'
import IsShowMyListSubMenu from './IsShowMyListSubMenu'
import IsShowExitBtn from './IsShowExitBtn'
import IsNewListUI from './IsNewListUI'
import { useI18n } from '@/lang/i18n'
import NavMenu from '@/screens/Home/Views/Setting/settings/Basic/NavMenu.tsx'

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <Section title={t('setting_basic')} sectionId="setting_basic">
        <IsPlayDetailKeepAwake />
        <IsNewListUI />
        <IsShowMyListSubMenu />
        <IsPlayDetailNewUI />
        <IsStartupAutoPlay />
        <IsUseSystemFileSelector />
        <IsAlwaysKeepStatusbarHeight />
        <IsShowExitBtn />
        <IsHomePageScroll />
        <LandscapeMode />
        <DrawerLayoutPosition />
        <Language />
        <ShareType />
      </Section>
      <Section title={t('setting_basic_nav_menu')} sectionId="setting_basic_nav_menu">
        <NavMenu />
      </Section>
    </>
  )
})
