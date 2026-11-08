import { memo } from 'react'

import Section from '../../components/Section'
import AddMusicLocationType from './AddMusicLocationType'
import ClickJoinPlayList from './ClickJoinPlayList'
import SplitLeaderboard from './SplitLeaderboard'

import { useI18n } from '@/lang'
import MenuSettings from '@/screens/Home/Views/Setting/settings/List/MenuSettings.tsx'

export const ListContent = memo(() => (
  <>
    <AddMusicLocationType />
    <SplitLeaderboard />
    <ClickJoinPlayList />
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
