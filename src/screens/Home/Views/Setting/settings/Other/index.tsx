import { memo } from 'react'

import { useI18n } from '@/lang'
import Section from '../../components/Section'
import ResourceCache from './ResourceCache'
import DislikeList from './DislikeList'
import Log from './Log'

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <Section
        title={t('setting_data_clean')}
        titleEn="cleanup"
        index="03"
        count={3}
        sectionId="data_clean"
      >
        <ResourceCache />
      </Section>
      <Section
        title={t('setting_other_log')}
        titleEn="log"
        index="04"
        count={3}
        sectionId="data_log"
      >
        <Log />
        <DislikeList />
      </Section>
    </>
  )
})
