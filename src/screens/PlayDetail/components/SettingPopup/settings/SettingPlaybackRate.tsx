import { useState } from 'react'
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
  const [draft, setDraft] = useState(playbackRate)
  const [isSliding, setSliding] = useState(false)
  const t = useI18n()
  const shown = isSliding ? draft : playbackRate

  return (
    <SliderRow
      label={t('play_detail_setting_playback_rate')}
      en="play rate"
      valueText={`${(shown / 100).toFixed(2)}×`}
      value={shown}
      minimumValue={MIN_VALUE}
      maximumValue={MAX_VALUE}
      step={1}
      ticks={['0.6', '1.3', '2.0']}
      onChange={(value) => {
        const next = Math.trunc(value)
        setDraft(next)
        void setPlaybackRate(parseFloat((next / 100).toFixed(2)))
      }}
      onSlidingStart={() => {
        setSliding(true)
      }}
      onSlidingComplete={(value) => {
        setSliding(false)
        const next = Math.trunc(value)
        const rate = next / 100
        void setLyricPlaybackRate(rate)
        void updateMetaData(playerState.musicInfo, playerState.isPlay, playerState.lastLyric, true)
        if (playbackRate === next) return
        updateSetting({ 'player.playbackRate': rate })
      }}
    />
  )
}
