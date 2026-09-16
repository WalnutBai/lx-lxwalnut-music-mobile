import { useState } from 'react'

import { View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import Slider, { type SliderProps } from '@/components/common/Slider'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import styles from './style'

/**
 * 播放详情页背景模糊度。
 * 档位与「设置 → 主题设置 → 主题布局 → 全局背景模糊」完全一致：0–10，步长 1。
 * 仅在「跟随全局」关闭时生效（开启时置灰提示，但拖动仍会把值存进当前方向的档案）。
 *
 * 注意：这里只影响「背景风格 = 跟随全局」那条渲染分支（ImageBackground）。
 * 背景风格选「模糊渐变」时背景由封面渐变 + 原生真高斯决定，不受本滑块影响。
 */
const BgBlur = () => {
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
    <View style={[styles.container, isFollowGlobal ? styles.inactive : null]}>
      <Text>{t('play_detail_setting_bg_blur')}</Text>
      <View style={styles.content}>
        <Text style={styles.label} color={theme['c-font-label']}>
          {isSliding ? sliderValue : blur}
        </Text>
        <Slider
          minimumValue={0}
          maximumValue={10}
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
