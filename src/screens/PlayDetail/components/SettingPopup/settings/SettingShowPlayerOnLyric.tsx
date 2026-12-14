import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import Card from '../components/Card'
import { AkSwitch } from '@/screens/Home/Views/Setting/prts'

export default () => {
  const t = useI18n()
  const label = t('play_detail_setting_show_player_on_lyric')
  const isShowPlayer = useSettingValue('playDetail.isShowPlayerOnLyric')

  return (
    <Card
      full
      label={label}
      active={isShowPlayer}
      right={
        <AkSwitch
          value={isShowPlayer}
          onChange={(value) => {
            updateSetting({ 'playDetail.isShowPlayerOnLyric': value })
          }}
        />
      }
    />
  )
}
