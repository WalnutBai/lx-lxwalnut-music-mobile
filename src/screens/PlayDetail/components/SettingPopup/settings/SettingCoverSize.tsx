import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import SliderRow from '../components/SliderRow'

const MIN = 50
const MAX = 150
const STEP = 2

export default () => {
  const coverSize = useSettingValue('playDetail.style.coverSize')
  const t = useI18n()

  return (
    <SliderRow
      label={t('play_detail_setting_cover_size')}
      value={coverSize}
      min={MIN}
      max={MAX}
      step={STEP}
      suffix="%"
      onCommit={(value) => {
        if (coverSize === value) return
        updateSetting({ 'playDetail.style.coverSize': value })
      }}
    />
  )
}
