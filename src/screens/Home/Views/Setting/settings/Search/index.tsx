import { memo } from 'react'

import Panel from '../Content/Panel'
import IsShowHotSearch from './IsShowHotSearch'
import IsShowHistorySearch from './IsShowHistorySearch'

import { useI18n } from '@/lang'

export const SearchContent = memo(() => (
  <>
    <IsShowHotSearch />
    <IsShowHistorySearch last />
  </>
))

export default memo(() => {
  const t = useI18n()

  return (
    <Panel
      title={t('setting_search')}
      titleEn="SEARCH CONTENT"
      sectionId="setting_search"
      index="01"
      count={2}
    >
      <SearchContent />
    </Panel>
  )
})
