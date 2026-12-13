import { memo, useCallback, useMemo, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'

import { GLASS_STYLE_ORDER, type GlassStyle } from '@/components/player/PlayerBar/LiquidGlass'
import Text from '@/components/common/Text'
import defaultSetting from '@/config/defaultSetting'
import { updateSetting } from '@/core/common'
import { useI18n, type Message } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import SelectRow from '../../components/SelectRow'
import Slider, { type SliderProps } from '../../components/Slider'
import AkButton from '../../prts/AkButton'
import AkPanel from '../../prts/AkPanel'
import { useAk } from '../../prts/useAk'
import PlayerSwitch from './PlayerSwitch'
import { AK_MONO } from './mono'
import { useExpanded } from './useExpanded'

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
  const { ak, s } = useAk()
  const [sliderValue, setSliderValue] = useState(value)
  const [isSliding, setSliding] = useState(false)

  const handleSlidingStart = useCallback<NonNullable<SliderProps['onSlidingStart']>>(() => {
    setSliding(true)
  }, [])

  const handleValueChange = useCallback<NonNullable<SliderProps['onValueChange']>>((v) => {
    setSliderValue(v)
  }, [])

  const handleSlidingComplete = useCallback(
    (v: number) => {
      setSliding(false)
      onSlidingComplete(v)
    },
    [onSlidingComplete]
  )

  return (
    <View
      style={{
        minHeight: s(44),
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: s(12),
        paddingRight: s(12),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: ak.borderSubtle,
      }}
    >
      <Text size={14} color={ak.fg} numberOfLines={1} style={{ flexShrink: 1, marginRight: s(8) }}>
        {label}
      </Text>
      <Text
        size={11}
        color={ak.accent}
        style={{
          width: s(38),
          textAlign: 'right',
          marginRight: s(4),
          fontFamily: AK_MONO,
          letterSpacing: s(11) * 0.04,
        }}
      >
        {isSliding ? format(sliderValue) : format(value)}
      </Text>
      <View style={{ flex: 1 }}>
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
    </View>
  )
}

interface Props {
  bare?: boolean
}

export default memo(({ bare = false }: Props) => {
  const t = useI18n()
  const { ak, s } = useAk()
  const [expanded, setExpanded] = useExpanded('setting_player_liquid_glass', false)
  const supported = isLiquidGlassSupported()
  const opacity = useSettingValue('player.liquidGlassOpacity') ?? DEFAULT_OPACITY
  const shadow = useSettingValue('player.liquidGlassShadow') ?? DEFAULT_SHADOW
  const glassStyle = useSettingValue('player.liquidGlassStyle') ?? DEFAULT_STYLE
  const effect = useSettingValue('player.liquidGlassEffect') ?? DEFAULT_EFFECT
  const tintOpacity = useSettingValue('player.liquidGlassTintOpacity') ?? DEFAULT_TINT_OPACITY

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
        label: t(`setting_play_liquid_glass_style_${style}` as keyof Message),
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
      <PlayerSwitch
        settingKey="player.liquidGlassEnabled"
        labelKey="setting_play_liquid_glass_enable"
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
      <SelectRow
        label={t('setting_play_liquid_glass_style')}
        options={styleOptions}
        activeId={glassStyle}
        onSelect={(id) => setGlassStyle(id as GlassStyle)}
        minWidth={150}
      />
      <View style={{ paddingHorizontal: s(12), paddingTop: s(8), paddingBottom: s(4) }}>
        <AkButton onPress={handleReset} stretch>
          {t('setting_play_liquid_glass_reset')}
        </AkButton>
      </View>
    </>
  ) : (
    <View style={{ paddingHorizontal: s(12), paddingVertical: s(12) }}>
      <Text size={12} color={ak.fgMuted} style={{ lineHeight: s(12) * 1.7 }}>
        {t('setting_play_liquid_glass_tip_unsupported')}
      </Text>
    </View>
  )

  if (bare) return body

  return (
    <AkPanel
      title={t('setting_play_liquid_glass')}
      titleEn="Liquid Glass"
      collapsible
      initialExpanded={expanded}
      onToggle={setExpanded}
      style={{ marginHorizontal: s(10), marginTop: s(8) }}
    >
      {body}
    </AkPanel>
  )
})
