import { memo } from 'react'

import Section from '../../components/Section'
import SubSectionHeading from '../../components/SubSectionHeading'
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
import OnlinePlatformVisibility from './OnlinePlatformVisibility'
import { useI18n } from '@/lang/i18n'

export default memo(() => {
  const t = useI18n()


  return (
    <>
      <Section title={t('setting_basic')}>
        <IsAlwaysKeepStatusbarHeight />
        <IsUseSystemFileSelector />
        <IsStartupAutoPlay />
        <IsStartupPushPlayDetailScreen />
        <IsHomePageScroll />
        <Language />
        <ShareType />
        <LandscapeMode />
        <DrawerLayoutPosition />
        {/* 「榜单分离」已移到「搜索与列表 → 列表布局管理」（2026-11-02 用户要求） */}
        <FontSize />
        <SubSectionHeading title={t('setting_online_platform_visibility')} />
        <OnlinePlatformVisibility />
      </Section>
    </>
  )
})
