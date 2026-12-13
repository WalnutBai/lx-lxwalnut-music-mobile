import { useI18n } from '@/lang'
import { memo } from 'react'

import Section from '../../components/Section'
import Part from './Part'

export default memo(() => {
  const t = useI18n()

  return (
    <Section
      title={t('setting_backup')}
      titleEn="backup"
      index="01"
      count={12}
      sectionId="data_backup"
    >
      <Part />
    </Section>
  )
})
