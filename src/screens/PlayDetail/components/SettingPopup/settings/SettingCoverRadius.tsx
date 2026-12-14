import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import SliderRow from '../components/SliderRow'

const MIN = 0
const MAX = 40
const STEP = 2

const pad2 = (value: number) => String(Math.round(value)).padStart(2, '0')

export default () => {
  const coverRadius = useSettingValue('playDetail.style.coverRadius')
  const t = useI18n()

  return (
    <SliderRow
      label={t('play_detail_setting_cover_radius')}
      value={coverRadius}
      min={MIN}
      max={MAX}
      step={STEP}
      formatValue={(value) => `${pad2(value)}px`}
      onCommit={(value) => {
        if (coverRadius === value) return
        updateSetting({ 'playDetail.style.coverRadius': value })
      }}
    />
  )
}
