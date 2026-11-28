import { memo } from 'react'

import Section from '../../components/Section'
import IsShowHotSearch from './IsShowHotSearch'
import IsShowHistorySearch from './IsShowHistorySearch'

import { useI18n } from '@/lang'

export const SearchContent = memo(() => (
  <>
    <IsShowHotSearch />
    <IsShowHistorySearch />
  </>
))

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_search')} sectionId="setting_search">
      <SearchContent />
    </Section>
  )
})
