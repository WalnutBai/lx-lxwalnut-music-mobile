import { useI18n } from '@/lang'
import { memo } from 'react'

import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import Part from './Part'

export default memo(() => {
  const t = useI18n()

  return (
    <EnterBlock>
      <Section
        title={t('setting_data_backup')}
        index="01"
        count={6}
        sectionId="data_backup"
      >
        <Part />
      </Section>
    </EnterBlock>
  )
})
