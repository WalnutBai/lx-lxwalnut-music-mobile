import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { setVolume } from '@/plugins/player'
import {
  cancelXiaomiVolumeThrottle,
  setXiaomiVolume,
  setXiaomiVolumeThrottled,
} from '@/core/xiaomusic/push'
import SliderRow from '../components/SliderRow'

export default () => {
  const t = useI18n()
  const castEnabled = useSettingValue('common.xiaoai_cast')
  const playerVolume = Math.trunc(useSettingValue('player.volume') * 100)
  const speakerVolume = Math.trunc(Number(useSettingValue('common.xiaomi_volume')))
  const volume =
    castEnabled && speakerVolume >= 0 ? speakerVolume : castEnabled ? 100 : playerVolume

  return (
    <SliderRow
      label={castEnabled ? t('xiaomusic_speaker_volume') : t('play_detail_setting_volume')}
      value={volume}
      min={0}
      max={100}
      step={1}
      formatValue={(value) => `${Math.trunc(value)}%`}
      onValueChange={(value) => {
        const next = Math.trunc(value)
        if (castEnabled) {
          setXiaomiVolumeThrottled(next)
          return
        }
        void setVolume(next / 100)
      }}
      onSlidingComplete={(value) => {
        const next = Math.trunc(value)
        if (castEnabled) {
          cancelXiaomiVolumeThrottle()
          if (speakerVolume == next) return
          updateSetting({ 'common.xiaomi_volume': next })
          void setXiaomiVolume(next)
          return
        }
        if (playerVolume == next) return
        updateSetting({ 'player.volume': next / 100 })
      }}
      onCommit={(value) => {
        const next = Math.trunc(value)
        if (castEnabled) {
          if (speakerVolume == next) return
          updateSetting({ 'common.xiaomi_volume': next })
          return
        }
        if (playerVolume == next) return
        updateSetting({ 'player.volume': next / 100 })
      }}
    />
  )
}
