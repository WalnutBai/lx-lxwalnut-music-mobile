import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import Card from '../components/Card'
import RectSwitch from '../components/RectSwitch'

export default () => {
  const t = useI18n()
  const label = t('play_detail_setting_cover_spin')
  const isCoverSpin = useSettingValue('playDetail.isCoverSpin')

  return (
    <Card
      full
      label={label}
      value={isCoverSpin ? 'ON' : 'OFF'}
      active={isCoverSpin}
      right={
        <RectSwitch
          value={isCoverSpin}
          accessibilityLabel={label}
          onChange={(value) => {
            updateSetting({ 'playDetail.isCoverSpin': value })
          }}
        />
      }
    />
  )
}