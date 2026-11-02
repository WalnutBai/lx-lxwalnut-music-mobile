import { useState } from 'react'

import { View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import Text from '../PopupText'
import { useSettingValue } from '@/store/setting/hook'
import Slider, { type SliderProps } from '@/components/common/Slider'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'
import { setVolume } from '@/plugins/player'
import {
  cancelXiaomiVolumeThrottle,
  setXiaomiVolume,
  setXiaomiVolumeThrottled,
} from '@/core/xiaomusic/push'

const Volume = () => {
  const theme = useTheme()
  const t = useI18n()
  const castEnabled = useSettingValue('common.xiaoai_cast')
  const playerVolume = Math.trunc(useSettingValue('player.volume') * 100)
  const speakerVolume = Math.trunc(Number(useSettingValue('common.xiaomi_volume')))
  const volume =
    castEnabled && speakerVolume >= 0 ? speakerVolume : castEnabled ? 100 : playerVolume
  const [sliderSize, setSliderSize] = useState(volume)
  const [isSliding, setSliding] = useState(false)

  const handleSlidingStart: SliderProps['onSlidingStart'] = () => {
    setSliding(true)
  }
  const handleValueChange: SliderProps['onValueChange'] = (value) => {
    value = Math.trunc(value)
    setSliderSize(value)
    if (castEnabled) {
      setXiaomiVolumeThrottled(value)
      return
    }
    void setVolume(value / 100)
  }
  const handleSlidingComplete: SliderProps['onSlidingComplete'] = (value) => {
    setSliding(false)
    value = Math.trunc(value)
    if (castEnabled) {
      cancelXiaomiVolumeThrottle()
      if (speakerVolume == value) return
      updateSetting({ 'common.xiaomi_volume': value })
      void setXiaomiVolume(value)
      return
    }
    if (playerVolume == value) return
    updateSetting({ 'player.volume': value / 100 })
  }

  return (
    <View style={styles.container}>
      <Text>{castEnabled ? t('xiaomusic_speaker_volume') : t('play_detail_setting_volume')}</Text>
      <View style={styles.content}>
        <Text style={styles.label} color={theme['c-font-label']}>
          {isSliding ? sliderSize : volume}
        </Text>
        <Slider
          minimumValue={0}
          maximumValue={100}
          onSlidingComplete={handleSlidingComplete}
          onValueChange={handleValueChange}
          onSlidingStart={handleSlidingStart}
          step={1}
          value={volume}
        />
      </View>
    </View>
  )
}

export default Volume
