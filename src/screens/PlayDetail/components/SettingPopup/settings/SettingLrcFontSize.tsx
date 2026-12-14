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
  const t = useI18n()

  return (
    <SliderRow
      label={t('play_detail_setting_lrc_font_size')}
      value={lrcFontSize}
      min={MIN}
      max={MAX}
      step={STEP}
      suffix="%"
      onCommit={(value) => {
        if (lrcFontSize === value) return
        updateSetting({ [settingKey]: value })
      }}
    />
  )
}
