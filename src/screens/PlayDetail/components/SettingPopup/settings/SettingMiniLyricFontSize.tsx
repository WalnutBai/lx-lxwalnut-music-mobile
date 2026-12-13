import { useState } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import SliderRow from '../components/SliderRow'

const MIN = 80
const MAX = 250
const STEP = 10

export default () => {
  const fontSize = useSettingValue('playDetail.style.miniLyricFontSize')
  const [draft, setDraft] = useState(fontSize)
  const [isSliding, setSliding] = useState(false)
  const t = useI18n()
  const shown = isSliding ? draft : fontSize

  return (
    <SliderRow
      label={t('play_detail_setting_mini_lyric_font_size')}
      en="mini lyrics"
      valueText={(shown / 10).toFixed(1)}
      value={shown}
      minimumValue={MIN}
      maximumValue={MAX}
      step={STEP}
      ticks={['8.0', '16.5', '25.0']}
      onChange={setDraft}
      onSlidingStart={() => {
        setSliding(true)
      }}
      onSlidingComplete={(value) => {
        setSliding(false)
        if (fontSize === value) return
        updateSetting({ 'playDetail.style.miniLyricFontSize': value })
      }}
    />
  )
}
