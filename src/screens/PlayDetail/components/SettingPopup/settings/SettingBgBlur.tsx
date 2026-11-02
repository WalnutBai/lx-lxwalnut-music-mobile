import { useState } from 'react'

import { View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import Text from '../PopupText'
import { useSettingValue } from '@/store/setting/hook'
import Slider, { type SliderProps } from '@/components/common/Slider'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'

const BgBlur = ({ inline = false }: { inline?: boolean } = {}) => {
  const theme = useTheme()
  const blur = useSettingValue('playDetail.bgBlur')
  const isFollowGlobal = useSettingValue('playDetail.bgFollowGlobal')
  const [sliderValue, setSliderValue] = useState(blur)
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
    if (blur == value) return
    updateSetting({ 'playDetail.bgBlur': value })
  }

  return (
    <View
      style={[
        inline ? [styles.container, styles.containerInline] : styles.container,
        isFollowGlobal ? styles.inactive : null,
      ]}
    >
      <Text>{t('play_detail_setting_bg_blur')}</Text>
      <View style={styles.content}>
        <Text style={styles.label} color={theme['c-font-label']}>
          {isSliding ? sliderValue : blur}
        </Text>
        <Slider
          minimumValue={0}
          maximumValue={30}
          onSlidingComplete={handleSlidingComplete}
          onValueChange={handleValueChange}
          onSlidingStart={handleSlidingStart}
          step={1}
          value={blur}
        />
      </View>
    </View>
  )
}

export default BgBlur
