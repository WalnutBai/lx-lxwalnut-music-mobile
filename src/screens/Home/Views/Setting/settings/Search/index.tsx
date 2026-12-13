import { memo } from 'react'

import Section from '../../components/Section'
import IsShowHotSearch from './IsShowHotSearch'
import IsShowHistorySearch from './IsShowHistorySearch'

export const SearchContent = memo(() => (
  <>
    <IsShowHotSearch />
    <IsShowHistorySearch last />
  </>
))

export default memo(() => {
  return (
    <Section
      title="搜索"
      titleEn="SEARCH"
      index="01"
      count={2}
      sectionId="setting_search"
    >
      <SearchContent />
    </Section>
  )
})
