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

export default memo(() => {
  const t = useI18n()
  const blur = useSettingValue('theme.blur')
  const theme = useTheme()
  const [sliderSize, setSliderSize] = useState(blur)
  const [isSliding, setSliding] = useState(false)

  const handleSlidingStart = useCallback<NonNullable<SliderProps['onSlidingStart']>>(() => {
    setSliding(true)
  }, [])

  const handleValueChange = useCallback<NonNullable<SliderProps['onValueChange']>>((value) => {
    setSliderSize(value)
  }, [])

  const handleSlidingComplete = useCallback<NonNullable<SliderProps['onSlidingComplete']>>(
    (value) => {
      setSliding(false)
      if (blur === value) return
      updateSetting({ 'theme.blur': value })
    },
    [blur]
  )

  /*
    ⚠️ 值域是 0–20（20 档，每档 1），2026-09-19 由 0–10 扩档而来。
    该值直接作为 `blurRadius` 消费（PageContent 的 `BLUR_RADIUS`、各页的
    `blurRadius={blur}` / `blur={blur}`），没有归一化换算，所以只改上限即可。
    存量 0–10 的旧值仍落在新值域内、观感不变，因此不需要值域迁移。
  */
  return (
    <SubTitle title={'全局背景模糊'}>
      <View style={styles.content}>
        <Text style={[styles.value, { color: theme['c-primary-font'] }]}>
          {isSliding ? sliderSize : blur}
        </Text>
        <Slider
          minimumValue={0}
          maximumValue={20}
          onSlidingComplete={handleSlidingComplete}
          onValueChange={handleValueChange}
          onSlidingStart={handleSlidingStart}
          step={1}
          value={blur}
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
