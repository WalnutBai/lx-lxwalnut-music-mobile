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
import Blur from './Theme/Blur'
import CustomBg from './Theme/CustomBg'
import PicOpacity from './Theme/PicOpacity'
import SectionOpacity from './Theme/SectionOpacity'
import SubContainerOpacity from './Theme/SubContainerOpacity'
import BottomPlayerOpacity from './Theme/BottomPlayerOpacity'
import BottomPlayerRadius from './Theme/BottomPlayerRadius'
import HideNavigationBar from './Basic/HideNavigationBar'
import LyricDesktop from './LyricDesktop'

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <Section title={t('setting_theme')} sectionId="setting_theme">
        <Theme />
        <HideNavigationBar />
        <IsDarkTheme />
        {/* 主题模糊渐变 —— 紧跟在「切换暗色主题」下面 */}
        <IsThemeGradientBg />
        <IsFontShadow />
        <IsLandscapeStretch />
        <IsDynamicBg />
        {/* 播放详情页背景风格入口（模糊渐变/全局模糊）—— 紧跟在「使用动态背景」下面 */}
        <PlayDetailBgStyle />
        <IsDynamicBgGlobal />
        <IsAutoTheme />
        <CustomBg />
        <PicOpacity />
        <Blur />
        <SectionOpacity />
        <SubContainerOpacity />
        <BottomPlayerOpacity />
        <BottomPlayerRadius />
      </Section>
      <LyricDesktop />
    </>
  )
})
