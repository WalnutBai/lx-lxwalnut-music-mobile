import { memo } from 'react'
import { useI18n } from '@/lang/i18n'

import Section from '../../components/Section'
import Equalizer from '../Equalizer'
import AudioFx from '../AudioFx'

export default memo(() => {
  const t = useI18n()
  return (
    <Section title={t('setting_sound')} sectionId="setting_sound">
      <Equalizer showTitle={false} />
      <AudioFx showTitle={false} />
    </Section>
  )
})
