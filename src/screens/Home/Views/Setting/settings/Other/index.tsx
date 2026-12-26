import { memo } from 'react'

import { useI18n } from '@/lang'
import { EnterBlock } from '@/components/common/EnterAnim'
import Section from '../../components/Section'
import ResourceCache from './ResourceCache'
import DislikeList from './DislikeList'
import Log from './Log'

export default memo(() => {
  const t = useI18n()

  return (
    <>
      <EnterBlock>
        <Section title={t('setting_other')} index="04" count={2} sectionId="setting_other">
          <ResourceCache />
          <DislikeList />
        </Section>
      </EnterBlock>
      <EnterBlock>
        <Section title={t('setting_other_log')} index="05" count={3} sectionId="data_log">
          <Log />
        </Section>
      </EnterBlock>
    </>
  )
})
