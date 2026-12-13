import { memo, useCallback, useState } from 'react'
import { View } from 'react-native'
import SubTitle from '../components/SubTitle'
import Slider, { type SliderProps } from '../components/Slider'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { updateSetting } from '@/core/common'

const MARGIN_MAX = 100
const MARGIN_MIN = -100

const useMarginSlider = (
  settingKey: 'player.floatingPlayerLeftMargin' | 'player.floatingPlayerBottomMargin',
  current: number
) => {
  const [sliderValue, setSliderValue] = useState(current)
  const [isSliding, setSliding] = useState(false)

  const handleSlidingStart = useCallback<NonNullable<SliderProps['onSlidingStart']>>(() => {
    setSliding(true)
  }, [])

  const handleValueChange = useCallback<NonNullable<SliderProps['onValueChange']>>((value) => {
    setSliderValue(value)
  }, [])

  const handleSlidingComplete = useCallback<NonNullable<SliderProps['onSlidingComplete']>>(
    (value) => {
      setSliding(false)
      if (current === value) return
      updateSetting({ [settingKey]: value })
    },
    [current, settingKey]
  )

  return { sliderValue, isSliding, handleSlidingStart, handleValueChange, handleSlidingComplete }
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const leftMargin = useSettingValue('player.floatingPlayerLeftMargin') ?? 0
  const bottomMargin = useSettingValue('player.floatingPlayerBottomMargin') ?? 0

  const left = useMarginSlider('player.floatingPlayerLeftMargin', leftMargin)
  const bottom = useMarginSlider('player.floatingPlayerBottomMargin', bottomMargin)

  return (
    <SubTitle title={t('setting_player_floating_position')}>
      <View style={styles.content}>
        <Text style={styles.label}>{t('setting_player_floating_left_margin')}</Text>
        <Text style={[styles.value, { color: theme['c-primary-font'] }]}>
          {left.isSliding ? left.sliderValue : leftMargin}
        </Text>
        <Slider
          minimumValue={MARGIN_MIN}
          maximumValue={MARGIN_MAX}
          onSlidingComplete={left.handleSlidingComplete}
          onValueChange={left.handleValueChange}
          onSlidingStart={left.handleSlidingStart}
          step={1}
          value={leftMargin}
        />
      </View>
      <View style={styles.content}>
        <Text style={styles.label}>{t('setting_player_floating_bottom_margin')}</Text>
        <Text style={[styles.value, { color: theme['c-primary-font'] }]}>
          {bottom.isSliding ? bottom.sliderValue : bottomMargin}
        </Text>
        <Slider
          minimumValue={MARGIN_MIN}
          maximumValue={MARGIN_MAX}
          onSlidingComplete={bottom.handleSlidingComplete}
          onValueChange={bottom.handleValueChange}
          onSlidingStart={bottom.handleSlidingStart}
          step={1}
          value={bottomMargin}
        />
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  content: {
    flexGrow: 0,
    paddingHorizontal: 12,
    paddingVertical: 4,
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
  },
  label: {
    width: 68,
    fontSize: 13,
  },
  value: {
    width: 38,
    textAlign: 'right',
    marginRight: 4,
  },
})
