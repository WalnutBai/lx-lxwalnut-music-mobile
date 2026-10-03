import { memo, useCallback, useState } from 'react'
import { Platform, View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import CheckBoxItem from '../../components/CheckBoxItem'
import Slider, { type SliderProps } from '../../components/Slider'
import Button from '../../components/Button'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { GLASS_STYLE_ORDER, type GlassStyle } from '@/components/player/PlayerBar/LiquidGlass'

const DEFAULT_OPACITY = 100
const DEFAULT_SHADOW = 100

// 液态玻璃依赖 AGSL RuntimeShader，仅 Android 13（API 33）及以上可用
const isLiquidGlassSupported = () => Platform.OS === 'android' && Number(Platform.Version) >= 33

const formatInt = (value: number) => String(Math.round(value))

interface SliderRowProps {
  label: string
  value: number
  minimumValue: number
  maximumValue: number
  step: number
  format: (value: number) => string
  onSlidingComplete: (value: number) => void
}

const SliderRow = ({ label, value, minimumValue, maximumValue, step, format, onSlidingComplete }: SliderRowProps) => {
  const theme = useTheme()
  const [sliderValue, setSliderValue] = useState(value)
  const [isSliding, setSliding] = useState(false)

  const handleSlidingStart = useCallback<NonNullable<SliderProps['onSlidingStart']>>(() => {
    setSliding(true)
  }, [])

  const handleValueChange = useCallback<NonNullable<SliderProps['onValueChange']>>((v) => {
    setSliderValue(v)
  }, [])

  const handleSlidingComplete = useCallback<NonNullable<SliderProps['onSlidingComplete']>>(
    (v) => {
      setSliding(false)
      onSlidingComplete(v)
    },
    [onSlidingComplete]
  )

  return (
    <View style={styles.sliderRow}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, { color: theme['c-primary-font'] }]}>
        {isSliding ? format(sliderValue) : format(value)}
      </Text>
      <Slider
        minimumValue={minimumValue}
        maximumValue={maximumValue}
        step={step}
        value={value}
        onSlidingStart={handleSlidingStart}
        onValueChange={handleValueChange}
        onSlidingComplete={handleSlidingComplete}
      />
    </View>
  )
}

export default memo(() => {
  const t = useI18n()
  const supported = isLiquidGlassSupported()
  const enabled = useSettingValue('player.liquidGlassEnabled') === true
  const opacity = useSettingValue('player.liquidGlassOpacity') ?? DEFAULT_OPACITY
  const shadow = useSettingValue('player.liquidGlassShadow') ?? DEFAULT_SHADOW
  const glassStyle = useSettingValue('player.liquidGlassStyle') ?? 'halcyon'

  const setEnabled = useCallback((val: boolean) => {
    updateSetting({ 'player.liquidGlassEnabled': val })
  }, [])

  const handleOpacityComplete = useCallback((value: number) => {
    if (opacity === value) return
    updateSetting({ 'player.liquidGlassOpacity': value })
  }, [opacity])

  const handleShadowComplete = useCallback((value: number) => {
    if (shadow === value) return
    updateSetting({ 'player.liquidGlassShadow': value })
  }, [shadow])

  const setGlassStyle = useCallback((style: GlassStyle) => {
    updateSetting({ 'player.liquidGlassStyle': style })
  }, [])

  // 恢复默认参数：重置可调项，并顺带把已下线的效果强度/底色加强度残留值清回默认
  //（已下线的两键 effect/tintStrength 不再写回，任其在存储里自然淘汰，避免再次引入无用键）
  const handleReset = useCallback(() => {
    updateSetting({
      'player.liquidGlassOpacity': DEFAULT_OPACITY,
      'player.liquidGlassShadow': DEFAULT_SHADOW,
      'player.liquidGlassStyle': 'halcyon',
    })
  }, [])

  return (
    <SubTitle title={t('setting_play_liquid_glass')}>
      {supported ? (
        <>
          <CheckBoxItem check={enabled} label={t('setting_play_liquid_glass_enable')} onChange={setEnabled} />
          <SliderRow
            label={t('setting_play_liquid_glass_opacity')}
            value={opacity}
            minimumValue={0}
            maximumValue={100}
            step={5}
            format={formatInt}
            onSlidingComplete={handleOpacityComplete}
          />
          <SliderRow
            label={t('setting_play_liquid_glass_shadow')}
            value={shadow}
            minimumValue={0}
            maximumValue={200}
            step={5}
            format={formatInt}
            onSlidingComplete={handleShadowComplete}
          />
          {GLASS_STYLE_ORDER.map((style) => (
            <CheckBoxItem
              key={style}
              check={glassStyle === style}
              label={t(`setting_play_liquid_glass_style_${style}`)}
              onChange={() => setGlassStyle(style)}
            />
          ))}
          <View style={styles.btnRow}>
            <Button onPress={handleReset}>{t('setting_play_liquid_glass_reset')}</Button>
          </View>
        </>
      ) : (
        <Text style={styles.tip}>{t('setting_play_liquid_glass_tip_unsupported')}</Text>
      )}
    </SubTitle>
  )
})

const styles = createStyle({
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 5,
  },
  label: {
    flexShrink: 0,
    marginRight: 10,
  },
  value: {
    width: 44,
    textAlign: 'right',
    marginRight: 4,
  },
  btnRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  tip: {
    marginBottom: 5,
  },
})
