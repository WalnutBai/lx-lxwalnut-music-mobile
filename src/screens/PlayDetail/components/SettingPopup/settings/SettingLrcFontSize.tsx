import { useState } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import SliderRow from '../components/SliderRow'

const MIN = 100
const MAX = 300
const STEP = 2

export default ({ direction }: { direction: 'horizontal' | 'vertical' }) => {
  const settingKey =
    direction == 'horizontal'
      ? 'playDetail.horizontal.style.lrcFontSize'
      : 'playDetail.vertical.style.lrcFontSize'
  const lrcFontSize = useSettingValue(settingKey)
  const [draft, setDraft] = useState(lrcFontSize)
  const [isSliding, setSliding] = useState(false)
  const t = useI18n()
  const shown = isSliding ? draft : lrcFontSize

  return (
    <SliderRow
      label={t('play_detail_setting_lrc_font_size')}
      en="lyrics size"
      valueText={`${shown}%`}
      value={shown}
      minimumValue={MIN}
      maximumValue={MAX}
      step={STEP}
      ticks={['100', '200', '300']}
      onChange={setDraft}
      onSlidingStart={() => {
        setSliding(true)
      }}
      onSlidingComplete={(value) => {
        setSliding(false)
        if (lrcFontSize === value) return
        updateSetting({ [settingKey]: value })
      }}
    />
  )
}
