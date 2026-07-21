import { memo } from 'react'

import Section from '../../components/Section'
import Language from './Language'
import FontSize from './FontSize'
import ShareType from './ShareType'
import IsStartupAutoPlay from './IsStartupAutoPlay'
import IsEnableSlideSwitchSong from './IsEnableSlideSwitchSong'
import IsEnableWordByWordLyric from './IsEnableWordByWordLyric'
import IsOldPlayerStyle from './IsOldPlayerStyle'
import IsPlayDetailNewUI from './IsPlayDetailNewUI'
import IsStartupPushPlayDetailScreen from './IsStartupPushPlayDetailScreen'
import IsAutoHidePlayBar from './IsAutoHidePlayBar'
import IsHomePageScroll from './IsHomePageScroll'
import IsUseSystemFileSelector from './IsUseSystemFileSelector'
import IsAlwaysKeepStatusbarHeight from './IsAlwaysKeepStatusbarHeight'
import LandscapeMode from './LandscapeMode'
import DrawerLayoutPosition from './DrawerLayoutPosition'
import IsShowMyListSubMenu from './IsShowMyListSubMenu'
import IsNewListUI from './IsNewListUI'
import { useI18n } from '@/lang/i18n'
import NavMenu from "@/screens/Home/Views/Setting/settings/Basic/NavMenu.tsx";
import SourceName from "./SourceName";

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_basic')} sectionId="setting_basic">
      <IsEnableWordByWordLyric />
      <IsEnableSlideSwitchSong />
      <IsNewListUI />
      <IsShowMyListSubMenu />
      <IsPlayDetailNewUI />
      <IsStartupAutoPlay />
      <IsUseSystemFileSelector />
      <IsAlwaysKeepStatusbarHeight />
      <IsHomePageScroll />
      <IsOldPlayerStyle />
      <LandscapeMode />
      <DrawerLayoutPosition />
      <NavMenu />
      <Language />
      <FontSize />
      <ShareType />
      <SourceName />
    </Section>
  )
})
