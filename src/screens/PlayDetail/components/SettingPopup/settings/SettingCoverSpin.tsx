import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import Card from '../components/Card'
import { AkSwitch } from '@/screens/Home/Views/Setting/prts'

export default () => {
  const t = useI18n()
  const label = t('play_detail_setting_cover_spin')
  const isCoverSpin = useSettingValue('playDetail.isCoverSpin')

  return (
    <Card
      full
      label={label}
      active={isCoverSpin}
      right={
        <AkSwitch
          value={isCoverSpin}
          onChange={(value) => {
            updateSetting({ 'playDetail.isCoverSpin': value })
          }}
        />
      }
    />
  )
}
