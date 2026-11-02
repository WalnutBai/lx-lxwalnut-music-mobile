import { useState } from 'react'

import { View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import Text from '../PopupText'
import { useSettingValue } from '@/store/setting/hook'
import Slider, { type SliderProps } from '@/components/common/Slider'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'

const BgPicOpacity = () => {
  const theme = useTheme()
  const picOpacity = useSettingValue('playDetail.bgPicOpacity')
  const isFollowGlobal = useSettingValue('playDetail.bgFollowGlobal')
  const [sliderValue, setSliderValue] = useState(picOpacity)
  const [isSliding, setSliding] = useState(false)
  const t = useI18n()

  const handleSlidingStart: SliderProps['onSlidingStart'] = () => {
    setSliding(true)
  }
  const handleValueChange: SliderProps['onValueChange'] = (value) => {
    setSliderValue(value)
  }
  const handleSlidingComplete: SliderProps['onSlidingComplete'] = (value) => {
    setSliding(false)
    if (picOpacity == value) return
    updateSetting({ 'playDetail.bgPicOpacity': value })
  }

  return (
    <View style={[styles.container, isFollowGlobal ? styles.inactive : null]}>
      <Text>{t('play_detail_setting_bg_pic_opacity')}</Text>
      <View style={styles.content}>
        <Text style={styles.label} color={theme['c-font-label']}>
          {isSliding ? sliderValue : picOpacity}
        </Text>
        <Slider
          minimumValue={0}
          maximumValue={100}
          onSlidingComplete={handleSlidingComplete}
          onValueChange={handleValueChange}
          onSlidingStart={handleSlidingStart}
          step={1}
          value={picOpacity}
        />
      </View>
    </View>
  )
}

export default BgPicOpacity
