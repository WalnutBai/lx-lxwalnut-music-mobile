import { memo, useCallback, useMemo, useState } from 'react'
import { Platform, View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import CheckBoxItem from '../../components/CheckBoxItem'
import Select from '../../components/Select'
import Slider, { type SliderProps } from '../../components/Slider'
import Button from '../../components/Button'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { GLASS_STYLE_ORDER, type GlassStyle } from '@/components/player/PlayerBar/LiquidGlass'
import defaultSetting from '@/config/defaultSetting'

const DEFAULT_OPACITY = defaultSetting['player.liquidGlassOpacity']
const DEFAULT_SHADOW = defaultSetting['player.liquidGlassShadow']
const DEFAULT_EFFECT = defaultSetting['player.liquidGlassEffect']
const DEFAULT_TINT_OPACITY = defaultSetting['player.liquidGlassTintOpacity']
const DEFAULT_STYLE = defaultSetting['player.liquidGlassStyle']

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

const SliderRow = ({
  label,
  value,
  minimumValue,
  maximumValue,
  step,
  format,
  onSlidingComplete,
}: SliderRowProps) => {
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

interface Props {
  bare?: boolean
}

export default memo(({ bare = false }: Props) => {
  const t = useI18n()
  const supported = isLiquidGlassSupported()
  const enabled = useSettingValue('player.liquidGlassEnabled') === true
  const opacity = useSettingValue('player.liquidGlassOpacity') ?? DEFAULT_OPACITY
  const shadow = useSettingValue('player.liquidGlassShadow') ?? DEFAULT_SHADOW
  const glassStyle = useSettingValue('player.liquidGlassStyle') ?? DEFAULT_STYLE
  const effect = useSettingValue('player.liquidGlassEffect') ?? DEFAULT_EFFECT
  const tintOpacity = useSettingValue('player.liquidGlassTintOpacity') ?? DEFAULT_TINT_OPACITY

  const setEnabled = useCallback((val: boolean) => {
    updateSetting({ 'player.liquidGlassEnabled': val })
  }, [])

  const handleOpacityComplete = useCallback(
    (value: number) => {
      if (opacity === value) return
      updateSetting({ 'player.liquidGlassOpacity': value })
    },
    [opacity]
  )

  const handleShadowComplete = useCallback(
    (value: number) => {
      if (shadow === value) return
      updateSetting({ 'player.liquidGlassShadow': value })
    },
    [shadow]
  )

  const handleEffectComplete = useCallback(
    (value: number) => {
      if (effect === value) return
      updateSetting({ 'player.liquidGlassEffect': value })
    },
    [effect]
  )

  const handleTintOpacityComplete = useCallback(
    (value: number) => {
      if (tintOpacity === value) return
      updateSetting({ 'player.liquidGlassTintOpacity': value })
    },
    [tintOpacity]
  )

  const setGlassStyle = useCallback((style: GlassStyle) => {
    updateSetting({ 'player.liquidGlassStyle': style })
  }, [])

  const styleOptions = useMemo(
    () =>
      GLASS_STYLE_ORDER.map((style) => ({
        id: style as string,
        label: t(`setting_play_liquid_glass_style_${style}`),
      })),
    [t]
  )

  const handleReset = useCallback(() => {
    updateSetting({
      'player.liquidGlassOpacity': DEFAULT_OPACITY,
      'player.liquidGlassShadow': DEFAULT_SHADOW,
      'player.liquidGlassStyle': DEFAULT_STYLE,
      'player.liquidGlassEffect': DEFAULT_EFFECT,
      'player.liquidGlassTintOpacity': DEFAULT_TINT_OPACITY,
    })
  }, [])

  const body = supported ? (
    <>
      <CheckBoxItem
        check={enabled}
        label={t('setting_play_liquid_glass_enable')}
        onChange={setEnabled}
      />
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
      <SliderRow
        label={t('setting_play_liquid_glass_effect')}
        value={effect}
        minimumValue={25}
        maximumValue={200}
        step={5}
        format={formatInt}
        onSlidingComplete={handleEffectComplete}
      />
      <SliderRow
        label={t('setting_play_liquid_glass_tint_opacity')}
        value={tintOpacity}
        minimumValue={0}
        maximumValue={150}
        step={5}
        format={formatInt}
        onSlidingComplete={handleTintOpacityComplete}
      />
      <View style={styles.selectRow}>
        <Text style={styles.label}>{t('setting_play_liquid_glass_style')}</Text>
        <Select
          options={styleOptions}
          activeId={glassStyle}
          onSelect={(id) => setGlassStyle(id as GlassStyle)}
          minWidth={150}
        />
      </View>
      <View style={styles.btnRow}>
        <Button onPress={handleReset}>{t('setting_play_liquid_glass_reset')}</Button>
      </View>
    </>
  ) : (
    <Text style={styles.tip}>{t('setting_play_liquid_glass_tip_unsupported')}</Text>
  )

  if (bare) return body
  return <SubTitle title={t('setting_play_liquid_glass')}>{body}</SubTitle>
})

const styles = createStyle({
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 5,
  },
  selectRow: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
