import { memo } from 'react'

import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import ClickJoinPlayList from './ClickJoinPlayList'
import MenuSettings from './MenuSettings'

export const ListContent = memo(() => {
  return (
    <>
      <EnterBlock>
        <Section title="列表" titleEn="LIST" index="03" count={3} sectionId="setting_list">
          <ClickJoinPlayList />
        </Section>
      </EnterBlock>
      <EnterBlock>
        <Section title="菜单内容" titleEn="CONTENT" index="04" count={8} sectionId="setting_menu">
          <MenuSettings />
        </Section>
      </EnterBlock>
    </>
  )
})

export default memo(() => <ListContent />)
