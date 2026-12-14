import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import SliderRow from '../components/SliderRow'
import { setPlaybackRate, updateMetaData } from '@/plugins/player'
import { setPlaybackRate as setLyricPlaybackRate } from '@/core/lyric'
import playerState from '@/store/player/state'

const MIN_VALUE = 60
const MAX_VALUE = 200

export default () => {
  const playbackRate = Math.trunc(useSettingValue('player.playbackRate') * 100)
  const t = useI18n()

  const applyRate = (value: number) => {
    void setPlaybackRate(parseFloat((Math.trunc(value) / 100).toFixed(2)))
  }

  return (
    <SliderRow
      label={t('play_detail_setting_playback_rate')}
      value={playbackRate}
      min={MIN_VALUE}
      max={MAX_VALUE}
      step={1}
      formatValue={(value) => `${(value / 100).toFixed(1)}x`}
      onValueChange={applyRate}
      onSlidingComplete={(value) => {
        const rate = Math.trunc(value) / 100
        void setLyricPlaybackRate(rate)
        void updateMetaData(playerState.musicInfo, playerState.isPlay, playerState.lastLyric, true)
      }}
      onCommit={(value) => {
        if (playbackRate === value) return
        updateSetting({ 'player.playbackRate': value / 100 })
      }}
    />
  )
}
