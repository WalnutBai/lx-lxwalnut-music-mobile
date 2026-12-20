import { memo } from 'react'

import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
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
import ImmersiveFullscreen from './ImmersiveFullscreen'
import DrawerLayoutPosition from './DrawerLayoutPosition'
import SidebarDisplay from './SidebarDisplay'
import OnlinePlatformVisibility from './OnlinePlatformVisibility'
import { useI18n } from '@/lang/i18n'

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <EnterBlock>
        <Section
          title={t('setting_basic_group_general')}
          titleEn="GENERAL"
          index="01"
          count={6}
          sectionId="setting_basic_general"
        >
          <SplitLeaderboard />
          <IsAlwaysKeepStatusbarHeight />
          <IsUseSystemFileSelector />
          <IsStartupAutoPlay />
          <IsStartupPushPlayDetailScreen />
          <IsHomePageScroll />
        </Section>
      </EnterBlock>
      <EnterBlock>
        <Section
          title={t('setting_basic_group_interface')}
          titleEn="INTERFACE"
          index="02"
          count={7}
          sectionId="setting_basic_interface"
        >
          <Language />
          <ShareType />
          <LandscapeMode />
          <ImmersiveFullscreen />
          <DrawerLayoutPosition />
          <FontSize />
          <ShowSidebarFooter last />
        </Section>
      </EnterBlock>
      <EnterBlock>
        <SidebarDisplay />
      </EnterBlock>
      <EnterBlock>
        <OnlinePlatformVisibility />
      </EnterBlock>
    </>
  )
})
