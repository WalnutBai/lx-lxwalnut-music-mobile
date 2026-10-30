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
import defaultSetting from '@/config/defaultSetting'

/*
  「恢复默认参数」用的目标值**直接取自 `config/defaultSetting.ts`**，不在这里再抄一份数字。

  理由：这五项的出厂值就是 `defaultSetting` 里那五行，抄一份等于同一个事实两个来源 ——
  以后谁把出厂值从 100 改成 80，这个按钮会把用户重置回**旧的** 100，而且不会有任何报错，
  只有对比设置页初始值才发现。这类"看起来对、其实是旧值"的错误，本轮已经清过好几处。
*/
const DEFAULT_OPACITY = defaultSetting['player.liquidGlassOpacity']
const DEFAULT_SHADOW = defaultSetting['player.liquidGlassShadow']
const DEFAULT_EFFECT = defaultSetting['player.liquidGlassEffect']
const DEFAULT_TINT_OPACITY = defaultSetting['player.liquidGlassTintOpacity']
const DEFAULT_STYLE = defaultSetting['player.liquidGlassStyle']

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
  const glassStyle = useSettingValue('player.liquidGlassStyle') ?? DEFAULT_STYLE
  const effect = useSettingValue('player.liquidGlassEffect') ?? DEFAULT_EFFECT
  const tintOpacity = useSettingValue('player.liquidGlassTintOpacity') ?? DEFAULT_TINT_OPACITY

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

  const handleEffectComplete = useCallback((value: number) => {
    if (effect === value) return
    updateSetting({ 'player.liquidGlassEffect': value })
  }, [effect])

  const handleTintOpacityComplete = useCallback((value: number) => {
    if (tintOpacity === value) return
    updateSetting({ 'player.liquidGlassTintOpacity': value })
  }, [tintOpacity])

  const setGlassStyle = useCallback((style: GlassStyle) => {
    updateSetting({ 'player.liquidGlassStyle': style })
  }, [])

  // 恢复默认参数：把五项可调键一次性写回默认。
  // 注：effect / tintOpacity 曾在旧版下线过，2026-10-30 按上游 LE 的设置语义重新接回
  // （`common.liquidGlassEffect` / `common.liquidGlassTintOpacity`），因此这里必须一并重置，
  // 否则用户点了「恢复默认参数」后折射强度/底色浓度仍停在旧值。
  const handleReset = useCallback(() => {
    updateSetting({
      'player.liquidGlassOpacity': DEFAULT_OPACITY,
      'player.liquidGlassShadow': DEFAULT_SHADOW,
      'player.liquidGlassStyle': DEFAULT_STYLE,
      'player.liquidGlassEffect': DEFAULT_EFFECT,
      'player.liquidGlassTintOpacity': DEFAULT_TINT_OPACITY,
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
          {/*
            折射强度走 LE 的连续缩放（0.25~2 → 存 25~200），不是只切三档预设：
            四项参数（折射带高/位移/模糊/色散）同乘，默认 100 = 预设原值
          */}
          <SliderRow
            label={t('setting_play_liquid_glass_effect')}
            value={effect}
            minimumValue={25}
            maximumValue={200}
            step={5}
            format={formatInt}
            onSlidingComplete={handleEffectComplete}
          />
          {/* 底色浓度：0~150 ⇒ 0~1.5，乘在 0.46/0.58 基线上（LE liquidGlassTintOpacity 同义） */}
          <SliderRow
            label={t('setting_play_liquid_glass_tint_opacity')}
            value={tintOpacity}
            minimumValue={0}
            maximumValue={150}
            step={5}
            format={formatInt}
            onSlidingComplete={handleTintOpacityComplete}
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
