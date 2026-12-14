import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import SliderRow from '../components/SliderRow'

const MIN = 80
const MAX = 250
const STEP = 10

export default () => {
  const fontSize = useSettingValue('playDetail.style.miniLyricFontSize')
  const t = useI18n()

  return (
    <SliderRow
      label={t('play_detail_setting_mini_lyric_font_size')}
      value={fontSize}
      min={MIN}
      max={MAX}
      step={STEP}
      formatValue={(value) => `${Math.round(value / 10)}%`}
      onCommit={(value) => {
        if (fontSize === value) return
        updateSetting({ 'playDetail.style.miniLyricFontSize': value })
      }}
    />
  )
}
