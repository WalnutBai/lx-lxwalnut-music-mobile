import { memo } from 'react'

import Section from '../../components/Section'
import SubSectionHeading from '../../components/SubSectionHeading'
import Language from './Language'
import FontSize from './FontSize'
import ShareType from './ShareType'
import SplitLeaderboard from './SplitLeaderboard'
import IsAlwaysKeepStatusbarHeight from './IsAlwaysKeepStatusbarHeight'
import IsUseSystemFileSelector from './IsUseSystemFileSelector'
import IsStartupAutoPlay from './IsStartupAutoPlay'
import IsStartupPushPlayDetailScreen from './IsStartupPushPlayDetailScreen'
import IsHomePageScroll from './IsHomePageScroll'
import ShowSidebarFooter from './ShowSidebarFooter'
import LandscapeMode from './LandscapeMode'
import CarModeDiagnostic from './CarModeDiagnostic'
import DrawerLayoutPosition from './DrawerLayoutPosition'
import SidebarDisplay from './SidebarDisplay'
import OnlinePlatformVisibility from './OnlinePlatformVisibility'
import { useI18n } from '@/lang/i18n'

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <Section title={t('setting_basic')}>
        <SplitLeaderboard />
        <IsAlwaysKeepStatusbarHeight />
        <IsUseSystemFileSelector />
        <IsStartupAutoPlay />
        <IsStartupPushPlayDetailScreen />
        <IsHomePageScroll />
        <ShowSidebarFooter />
        <Language />
        <ShareType />
        <LandscapeMode />
        <CarModeDiagnostic />
        <DrawerLayoutPosition />
        <SidebarDisplay />
        <FontSize />
        <SubSectionHeading title={t('setting_online_platform_visibility')} />
        <OnlinePlatformVisibility />
      </Section>
    </>
  )
})
