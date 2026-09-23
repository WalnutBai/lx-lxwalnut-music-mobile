import { memo, useCallback, useState } from 'react'
import { View } from 'react-native'

import Section from '../../components/Section'
import Theme from './Theme'
import IsAutoTheme from './IsAutoTheme'
import IsDynamicBg from './IsDynamicBg'
import IsDynamicBgGlobal from './IsDynamicBgGlobal'
import PlayDetailBgStyle from './PlayDetailBgStyle'
import IsFontShadow from './IsFontShadow'
import Blur from '@/screens/Home/Views/Setting/settings/Theme/Blur.tsx'
import CustomBg from '@/screens/Home/Views/Setting/settings/Theme/CustomBg.tsx'
import PicOpacity from '@/screens/Home/Views/Setting/settings/Theme/PicOpacity.tsx'
import SectionOpacity from '@/screens/Home/Views/Setting/settings/Theme/SectionOpacity.tsx'
import SubContainerOpacity from '@/screens/Home/Views/Setting/settings/Theme/SubContainerOpacity.tsx'
import SubTitle from '../../components/SubTitle'
import HideNavigationBar from '../Basic/HideNavigationBar'
import Slider, { type SliderProps } from '../../components/Slider'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import FontSize from '../Basic/FontSize'
import { updateSetting } from '@/core/common'

const BottomPlayerOpacity = memo(() => {
  const t = useI18n()
  const bottomPlayerBgOpacity = useSettingValue('theme.bottomPlayerBgOpacity') ?? 35
  const theme = useTheme()

  const [sliderValue, setSliderValue] = useState(bottomPlayerBgOpacity)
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
      if (bottomPlayerBgOpacity === value) return
      updateSetting({ 'theme.bottomPlayerBgOpacity': value })
    },
    [bottomPlayerBgOpacity]
  )

  return (
    <SubTitle title={t('setting_basic_theme_bottom_player_bg_opacity')}>
      <View style={styles.content}>
        <Text style={[styles.value, { color: theme['c-primary-font'] }]}>
          {isSliding ? sliderValue : bottomPlayerBgOpacity}
        </Text>
        <Slider
          minimumValue={0}
          maximumValue={100}
          onSlidingComplete={handleSlidingComplete}
          onValueChange={handleValueChange}
          onSlidingStart={handleSlidingStart}
          step={1}
          value={bottomPlayerBgOpacity}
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

export default memo(() => {
  const t = useI18n()
  return (
    <Section title={t('setting_theme')} sectionId="setting_theme">
      <Theme />
      <IsDynamicBg />
      <PlayDetailBgStyle />
      <IsDynamicBgGlobal />
      <IsAutoTheme />
      <PicOpacity />
      <Blur />
      <SectionOpacity />
      <SubContainerOpacity />
      <BottomPlayerOpacity />
      <IsFontShadow />
      <HideNavigationBar />
      <FontSize />
    </Section>
  )
})
