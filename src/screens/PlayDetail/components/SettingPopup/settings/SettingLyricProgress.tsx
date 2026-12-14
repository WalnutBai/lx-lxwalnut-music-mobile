import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import Card from '../components/Card'
import { AkSwitch } from '@/screens/Home/Views/Setting/prts'

export default () => {
  const t = useI18n()
  const label = t('play_detail_setting_show_lyric_progress_setting')
  const isShow = useSettingValue('playDetail.isShowLyricProgressSetting')

  return (
    <Card
      full
      label={label}
      active={isShow}
      right={
        <AkSwitch
          value={isShow}
          onChange={(value) => {
            updateSetting({ 'playDetail.isShowLyricProgressSetting': value })
          }}
        />
      }
    />
  )
}
