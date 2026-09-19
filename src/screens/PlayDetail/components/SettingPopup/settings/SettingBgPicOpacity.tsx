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
 * 播放详情页背景不透明度。
 * 档位与「设置 → 主题设置 → 主题布局 → 全局背景不透明度」完全一致：0–100，步长 1。
 * 仅在「跟随全局配置」关闭时生效（开启时置灰提示，但拖动仍会把值存进当前方向的档案）。
 */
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

  // ⚠️ 值域 0–100（步长 1 = 1%），消费点按 `值 / 100` 换算；
  // 与「全局背景不透明度」`theme.picOpacity` 完全一致，见那个文件的说明。
  // 2026-09-19：曾短暂改窄为 0–20，同日按用户要求回退到 0–100
  // （已折算过的设备由 `config/setting.ts` 的 `initSetting` 反向还原）。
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
