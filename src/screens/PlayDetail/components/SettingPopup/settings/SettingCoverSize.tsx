import { useState } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import SliderRow from '../components/SliderRow'

const MIN = 50
const MAX = 150
const STEP = 2

export default () => {
  const coverSize = useSettingValue('playDetail.style.coverSize')
  const [draft, setDraft] = useState(coverSize)
  const [isSliding, setSliding] = useState(false)
  const t = useI18n()
  const shown = isSliding ? draft : coverSize

  return (
    <SliderRow
      label={t('play_detail_setting_cover_size')}
      en="cover size"
      valueText={`${shown}%`}
      value={shown}
      minimumValue={MIN}
      maximumValue={MAX}
      step={STEP}
      ticks={['50', '100', '150']}
      onChange={setDraft}
      onSlidingStart={() => {
        setSliding(true)
      }}
      onSlidingComplete={(value) => {
        setSliding(false)
        if (coverSize === value) return
        updateSetting({ 'playDetail.style.coverSize': value })
      }}
    />
  )
}
