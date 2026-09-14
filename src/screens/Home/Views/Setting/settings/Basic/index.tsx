import { memo } from 'react'

import Section from '../../components/Section'
import Language from './Language'
import FontSize from './FontSize'
import ShareType from './ShareType'
import IsStartupAutoPlay from './IsStartupAutoPlay'
import IsStartupPushPlayDetailScreen from './IsStartupPushPlayDetailScreen'
import IsAutoHidePlayBar from './IsAutoHidePlayBar'
import IsHomePageScroll from './IsHomePageScroll'
import IsUseSystemFileSelector from './IsUseSystemFileSelector'
import IsAlwaysKeepStatusbarHeight from './IsAlwaysKeepStatusbarHeight'
import LandscapeMode from './LandscapeMode'
import DrawerLayoutPosition from './DrawerLayoutPosition'
import { useI18n } from '@/lang/i18n'
import NavMenu from '@/screens/Home/Views/Setting/settings/Basic/NavMenu.tsx'

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <Section title={t('setting_basic')} sectionId="setting_basic">
        <IsStartupAutoPlay />
        {/* 2026-09-14 修复："启动后打开播放详情页"开关被漏渲染——组件与开关逻辑一直都在，
            Home 也仍会读 player.startupPushPlayDetailScreen 决定是否 push 播放详情页，
            唯独这里少了这一行，导致该设置项从设置页消失。 */}
        <IsStartupPushPlayDetailScreen />
        <IsUseSystemFileSelector />
        <IsAlwaysKeepStatusbarHeight />
        <IsHomePageScroll />
        <Language />
        <ShareType />
        <LandscapeMode />
        <DrawerLayoutPosition />
        <FontSize />
      </Section>
      <Section title={t('setting_basic_nav_menu')} sectionId="setting_basic_nav_menu">
        <NavMenu />
      </Section>
    </>
  )
})
