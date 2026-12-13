import { memo } from 'react'

import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import AddMusicLocationType from './AddMusicLocationType'
import ClickJoinPlayList from './ClickJoinPlayList'
import MenuSettings from './MenuSettings'

export const ListContent = memo(() => {
  return (
    <>
      <EnterBlock>
        <Section title="列表" titleEn="LIST" index="02" count={4} sectionId="setting_list">
          <ClickJoinPlayList />
          <AddMusicLocationType />
        </Section>
      </EnterBlock>
      <EnterBlock>
        <Section title="菜单内容" titleEn="CONTENT" index="03" count={8} sectionId="setting_menu">
          <MenuSettings />
        </Section>
      </EnterBlock>
    </>
  )
})

export default memo(() => <ListContent />)
