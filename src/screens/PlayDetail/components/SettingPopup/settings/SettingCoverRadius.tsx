import { useState } from 'react'
import { View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import Slider, { type SliderProps } from '@/components/common/Slider'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'

const CoverRadius = () => {
  const theme = useTheme()
  const coverRadius = useSettingValue('playDetail.style.coverRadius')
  const [sliderRadius, setSliderRadius] = useState(coverRadius)
  const [isSliding, setSliding] = useState(false)
  const t = useI18n()

  const handleSlidingStart: SliderProps['onSlidingStart'] = () => {
    setSliding(true)
  }
  const handleValueChange: SliderProps['onValueChange'] = (value) => {
    setSliderRadius(value)
  }
  const handleSlidingComplete: SliderProps['onSlidingComplete'] = (value) => {
    setSliding(false)
    if (coverRadius == value) return
    updateSetting({ 'playDetail.style.coverRadius': value })
  }

  return (
    <View style={styles.container}>
      <Text>{t('play_detail_setting_cover_radius')}</Text>
      <View style={styles.content}>
        <Text style={styles.label} color={theme['c-font-label']}>
          {isSliding ? sliderRadius : coverRadius}
        </Text>
        <Slider
          minimumValue={0}
          maximumValue={40}
          onSlidingComplete={handleSlidingComplete}
          onValueChange={handleValueChange}
          onSlidingStart={handleSlidingStart}
          step={2}
          value={coverRadius}
        />
      </View>
    </View>
  )
}

export default CoverRadius
