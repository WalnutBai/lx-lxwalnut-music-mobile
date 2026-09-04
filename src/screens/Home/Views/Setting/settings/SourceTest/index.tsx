import { memo } from 'react'
import Section from '../../components/Section'
import SourceTest from '../Basic/SourceTest'
import { useI18n } from '@/lang/i18n'

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_basic_source_test_title')} sectionId="setting_source_test">
      <SourceTest standalone />
    </Section>
  )
})
