import { useState } from 'react'

import { View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import Slider, { type SliderProps } from '@/components/common/Slider'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'

const MiniLyricFontSize = () => {
  const theme = useTheme()
  const fontSize = useSettingValue('playDetail.style.miniLyricFontSize')
  const [sliderSize, setSliderSize] = useState(fontSize)
  const [isSliding, setSliding] = useState(false)
  const t = useI18n()

  const handleSlidingStart: SliderProps['onSlidingStart'] = (value) => {
    setSliding(true)
  }
  const handleValueChange: SliderProps['onValueChange'] = (value) => {
    setSliderSize(value)
  }
  const handleSlidingComplete: SliderProps['onSlidingComplete'] = (value) => {
    setSliding(false)
    if (fontSize == value) return
    updateSetting({ 'playDetail.style.miniLyricFontSize': value })
  }

  return (
    <View style={styles.container}>
      <Text>{t('play_detail_setting_mini_lyric_font_size')}</Text>
      <View style={styles.content}>
        <Text style={styles.label} color={theme['c-font-label']}>
          {(isSliding ? sliderSize : fontSize) / 10}
        </Text>
        <Slider
          minimumValue={80}
          maximumValue={250}
          onSlidingComplete={handleSlidingComplete}
          onValueChange={handleValueChange}
          onSlidingStart={handleSlidingStart}
          step={10}
          value={fontSize}
        />
      </View>
    </View>
  )
}

export default MiniLyricFontSize
