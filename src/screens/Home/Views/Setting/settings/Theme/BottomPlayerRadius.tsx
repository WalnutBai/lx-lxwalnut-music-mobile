import { memo, useCallback, useState } from 'react'
import { View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import Slider, { type SliderProps } from '../../components/Slider'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { updateSetting } from '@/core/common'

const RADIUS_MIN = 16
const RADIUS_MAX = 32

export default memo(() => {
  const t = useI18n()
  const bottomPlayerBgRadius = Math.min(
    RADIUS_MAX,
    Math.max(RADIUS_MIN, useSettingValue('theme.bottomPlayerBgRadius') ?? RADIUS_MIN)
  )
  const theme = useTheme()

  const [sliderValue, setSliderValue] = useState(bottomPlayerBgRadius)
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
      if (bottomPlayerBgRadius === value) return
      updateSetting({ 'theme.bottomPlayerBgRadius': value })
    },
    [bottomPlayerBgRadius]
  )

  return (
    <SubTitle title={t('setting_basic_theme_bottom_player_bg_radius')}>
      <View style={styles.content}>
        <Text style={[styles.value, { color: theme['c-primary-font'] }]}>
          {isSliding ? sliderValue : bottomPlayerBgRadius}
        </Text>
        <Slider
          minimumValue={RADIUS_MIN}
          maximumValue={RADIUS_MAX}
          onSlidingComplete={handleSlidingComplete}
          onValueChange={handleValueChange}
          onSlidingStart={handleSlidingStart}
          step={1}
          value={bottomPlayerBgRadius}
        />
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  content: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
  },
  value: {
    width: 44,
    textAlign: 'right',
    marginRight: 4,
  },
})
