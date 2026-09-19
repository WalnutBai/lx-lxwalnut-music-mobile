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
  const picOpacity = useSettingValue('theme.picOpacity')
  const theme = useTheme()

  const [sliderValue, setSliderValue] = useState(picOpacity)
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
      if (picOpacity === value) return
      updateSetting({ 'theme.picOpacity': value })
    },
    [picOpacity]
  )

  /*
    ⚠️ 值域是 0–100（步长 1 = 1%），消费点一律按 `值 / 100` 换算
    （PageContent / MusicActionSheet / PlayerPlaylist / DrawerNav / SettingPopup 共 5 处）。
    改这个上限必须同步改全部换算点，否则会出现「一半界面用新值域」的错位观感。

    2026-09-19：曾短暂收窄为 0–20，**同日按用户要求回退到 0–100** ——
    用户当时说错了对象（真正要改的是两处「模糊度」）。已经启动过一次、
    被旧折算逻辑改过的设备，由 `config/setting.ts` 的 `initSetting` 反向还原。
  */
  return (
    <SubTitle title={'全局背景不透明度'}>
      <View style={styles.content}>
        <Text style={[styles.value, { color: theme['c-primary-font'] }]}>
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
