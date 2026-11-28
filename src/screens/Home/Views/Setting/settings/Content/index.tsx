import { memo } from 'react'

import Section from '../../components/Section'
import SubSectionHeading from '../../components/SubSectionHeading'
import { SearchContent } from '../Search'
import { ListContent } from '../List'
import { useI18n } from '@/lang'

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_search')}>
      <SearchContent />
      <SubSectionHeading title={t('setting_list')} />
      <ListContent />
    </Section>
  )
})
