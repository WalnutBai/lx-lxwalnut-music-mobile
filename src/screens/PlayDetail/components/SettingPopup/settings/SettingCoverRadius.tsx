import { useState } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import SliderRow from '../components/SliderRow'

const MIN = 0
const MAX = 40
const STEP = 2

export default () => {
  const coverRadius = useSettingValue('playDetail.style.coverRadius')
  const [draft, setDraft] = useState(coverRadius)
  const [isSliding, setSliding] = useState(false)
  const t = useI18n()
  const shown = isSliding ? draft : coverRadius

  return (
    <SliderRow
      label={t('play_detail_setting_cover_radius')}
      en="cover radius"
      valueText={`${String(shown).padStart(2, '0')}px`}
      value={shown}
      minimumValue={MIN}
      maximumValue={MAX}
      step={STEP}
      ticks={['0', '20', '40']}
      onChange={setDraft}
      onSlidingStart={() => {
        setSliding(true)
      }}
      onSlidingComplete={(value) => {
        setSliding(false)
        if (coverRadius === value) return
        updateSetting({ 'playDetail.style.coverRadius': value })
      }}
    />
  )
}
