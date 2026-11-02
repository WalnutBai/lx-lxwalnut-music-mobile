import { memo } from 'react'

import Section from '../../components/Section'
import AddMusicLocationType from './AddMusicLocationType'
import IsClickPlayList from './IsClickPlayList'
import SplitLeaderboard from './SplitLeaderboard'

import { useI18n } from '@/lang'
import MenuSettings from '@/screens/Home/Views/Setting/settings/List/MenuSettings.tsx'
import IsOldMyListUI from './IsOldMyListUI'

export const ListContent = memo(() => (
  <>
    <AddMusicLocationType />
    {/* 「榜单分离」从基础设置挪来，放在「使用旧版我的列表抽屉样式」上侧（2026-11-02） */}
    <SplitLeaderboard />
    <IsOldMyListUI />
    <IsClickPlayList />
    <MenuSettings />
  </>
))

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_list')} sectionId="setting_list">
      <ListContent />
    </Section>
  )
})
