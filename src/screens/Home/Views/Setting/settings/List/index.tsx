import { memo } from 'react'

import Panel from '../Content/Panel'
import AddMusicLocationType from './AddMusicLocationType'
import ClickJoinPlayList from './ClickJoinPlayList'
import MenuSettings from './MenuSettings'

import { useI18n } from '@/lang'

export const ListContent = memo(() => {
  const t = useI18n()

  return (
    <>
      <Panel title={t('setting_list')} titleEn="LIST LAYOUT" sectionId="setting_list" index="02" count={4}>
        <ClickJoinPlayList />
        <AddMusicLocationType />
      </Panel>
      <Panel title="菜单设置" titleEn="CONTEXT MENU" sectionId="setting_menu" index="03" count={8}>
        <MenuSettings />
      </Panel>
    </>
  )
})

export default memo(() => <ListContent />)
