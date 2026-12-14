import { memo, useMemo } from 'react'
import { Pressable, ScrollView, TextInput, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Line, Path, Stop } from 'react-native-svg'

import Text from '@/components/common/Text'
import AkSlider from '@/components/common/AkSlider'
import { useI18n } from '@/lang/i18n'
import { useSheetPalette } from '@/components/common/menu/sheetKit'
import { setBassStrength, setVirtualizerStrength } from '@/utils/audioFx'
import AkSwitch from '../../prts/AkSwitch'
import useEqualizer, { STEP } from './useEqualizer'
import useAudioFx from './useAudioFx'

const CURVE_W = 320
const CURVE_H = 92
const CURVE_PAD = 20
const CURVE_MID = CURVE_H / 2
const CURVE_AMP = 34

const formatDb = (level: number) => {
  const db = level / STEP
  return `${db > 0 ? '+' : ''}${Number.isInteger(db) ? db : db.toFixed(1)}dB`
}

const Section = memo(({ children }: { children: React.ReactNode }) => {
  const { s, palette } = useSheetPalette()
  return (
    <View
      style={{
        marginHorizontal: s(14),
        marginTop: s(10),
        borderRadius: s(16),
        backgroundColor: palette.card,
        overflow: 'hidden',
      }}
    >
      {children}
    </View>
  )
})

const Row = memo(
  ({ label, value, right }: { label: string; value?: string; right?: React.ReactNode }) => {
    const { s, palette } = useSheetPalette()
    return (
      <View
        style={{
          minHeight: s(46),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(14),
          gap: s(8),
        }}
      >
        <Text size={14} color={palette.fg} numberOfLines={1} style={{ flexShrink: 1 }}>
          {label}
        </Text>
        <View style={{ flexGrow: 1, minWidth: s(6) }} />
        {value ? (
          <Text size={12} color={palette.fg2} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        {right}
      </View>
    )
  }
)

const Chip = memo(
  ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => {
    const { s, palette } = useSheetPalette()
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        style={{
          height: s(32),
          paddingHorizontal: s(14),
          borderRadius: s(16),
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: active ? palette.accent : palette.chip,
        }}
      >
        <Text size={12} color={active ? palette.accentFg : palette.fg2} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    )
  }
)

const FxSliderRow = memo(
  ({
    label,
    value,
    min,
    max,
    step,
    sliderValue,
    onSlider,
  }: {
    label: string
    value: string
    min: number
    max: number
    step: number
    sliderValue: number
    onSlider: (value: number) => void
  }) => {
    const { s, palette } = useSheetPalette()
    return (
      <View
        style={{
          height: s(40),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(14),
          gap: s(10),
        }}
      >
        <Text size={12} color={palette.fg2} numberOfLines={1} style={{ width: s(54) }}>
          {label}
        </Text>
        <AkSlider
          style={{ flex: 1 }}
          value={sliderValue}
          minimumValue={min}
          maximumValue={max}
          step={step}
          onValueChange={onSlider}
        />
        <Text
          size={12}
          color={palette.fg2}
          numberOfLines={1}
          style={{ width: s(42), textAlign: 'right' }}
        >
          {value}
        </Text>
      </View>
    )
  }
)

export default memo(() => {
  const { s, palette } = useSheetPalette()
  const t = useI18n()
  const eq = useEqualizer()
  const fx = useAudioFx()

  const bandCount = eq.bands
  const dbMax = useMemo(() => {
    const max = Math.max(Math.abs(eq.range[0]), Math.abs(eq.range[1])) / STEP
    return max > 0 ? max : 12
  }, [eq.range])

  const points = useMemo(() => {
    if (!bandCount) return []
    const span = CURVE_W - CURVE_PAD * 2
    return eq.levels.map((level, index) => ({
      x: CURVE_PAD + (bandCount > 1 ? (span * index) / (bandCount - 1) : span / 2),
      y: CURVE_MID - Math.max(-1, Math.min(1, level / STEP / dbMax)) * CURVE_AMP,
    }))
  }, [bandCount, eq.levels, dbMax])

  const curvePath = useMemo(() => {
    if (!points.length) return ''
    return points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ')
  }, [points])

  const areaPath = useMemo(() => {
    if (!points.length) return ''
    const last = points[points.length - 1]
    const first = points[0]
    return `${curvePath} L${last.x.toFixed(1)} ${CURVE_H} L${first.x.toFixed(1)} ${CURVE_H} Z`
  }, [curvePath, points])

  const loading = eq.status === 'loading' || fx.status === 'loading'
  const unsupported = eq.status === 'unsupported'

  if (loading) {
    return (
      <View style={{ paddingVertical: s(40), alignItems: 'center' }}>
        <Text size={13} color={palette.fg2}>
          {t('setting_equalizer_loading')}
        </Text>
      </View>
    )
  }

  if (unsupported) {
    return (
      <View style={{ paddingVertical: s(40), alignItems: 'center' }}>
        <Text size={13} color={palette.fg2}>
          {t('setting_equalizer_not_supported')}
        </Text>
      </View>
    )
  }

  return (
    <ScrollView
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: s(20) }}
    >
      <Section>
        <Row
          label={t('setting_equalizer_enable')}
          right={
            <AkSwitch
              value={eq.enabled}
              onChange={(next) => {
                eq.handleToggle(next)
              }}
            />
          }
        />
      </Section>

      <Section>
        <View style={{ paddingHorizontal: s(6), paddingTop: s(8) }}>
          <Svg width="100%" height={s(CURVE_H)} viewBox={`0 0 ${CURVE_W} ${CURVE_H}`}>
            <Defs>
              <LinearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={palette.accent} stopOpacity="0.28" />
                <Stop offset="1" stopColor={palette.accent} stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Line
              x1={CURVE_PAD}
              y1={CURVE_MID - CURVE_AMP}
              x2={CURVE_W - CURVE_PAD}
              y2={CURVE_MID - CURVE_AMP}
              stroke={palette.fg2}
              strokeOpacity={0.18}
              strokeDasharray="3 5"
            />
            <Line
              x1={CURVE_PAD}
              y1={CURVE_MID}
              x2={CURVE_W - CURVE_PAD}
              y2={CURVE_MID}
              stroke={palette.fg2}
              strokeOpacity={0.28}
              strokeDasharray="3 5"
            />
            <Line
              x1={CURVE_PAD}
              y1={CURVE_MID + CURVE_AMP}
              x2={CURVE_W - CURVE_PAD}
              y2={CURVE_MID + CURVE_AMP}
              stroke={palette.fg2}
              strokeOpacity={0.18}
              strokeDasharray="3 5"
            />
            <Path d={areaPath} fill="url(#eqFill)" />
            <Path
              d={curvePath}
              fill="none"
              stroke={palette.accent}
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {points.map((p, index) => (
              <Circle
                key={index}
                cx={p.x}
                cy={p.y}
                r={4}
                fill={palette.accent}
                stroke={palette.card}
                strokeWidth={2}
              />
            ))}
          </Svg>
        </View>

        {eq.levels.map((level, index) => (
          <View
            key={index}
            style={{
              height: s(40),
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: s(14),
              gap: s(10),
            }}
          >
            <Text size={12} color={palette.fg2} numberOfLines={1} style={{ width: s(48) }}>
              {eq.freqs[index] ?? '--'}
            </Text>
            <AkSlider
              style={{ flex: 1 }}
              value={level}
              minimumValue={eq.range[0]}
              maximumValue={eq.range[1]}
              step={STEP}
              onValueChange={(next) => {
                eq.handleBandChange(index, next)
              }}
            />
            <Text
              size={12}
              color={palette.fg}
              numberOfLines={1}
              style={{ width: s(46), textAlign: 'right' }}
            >
              {formatDb(level)}
            </Text>
          </View>
        ))}
      </Section>

      <Section>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            padding: s(8),
            gap: s(8),
          }}
        >
          {eq.presets.map((preset, index) => {
            const active = eq.selectedPreset === index && eq.selectedCustomId == null
            return (
              <Pressable
                key={`${preset.label}_${index}`}
                onPress={() => {
                  void eq.handlePreset(index)
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={{
                  width: '47%',
                  flexGrow: 1,
                  paddingVertical: s(9),
                  paddingHorizontal: s(11),
                  borderRadius: s(12),
                  backgroundColor: active ? palette.accent : palette.card,
                }}
              >
                <Text
                  size={13}
                  color={active ? palette.accentFg : palette.fg}
                  numberOfLines={1}
                  style={{ fontWeight: active ? '600' : '400' }}
                >
                  {preset.label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </Section>

      {eq.customPresets.length ? (
        <Section>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              padding: s(8),
              gap: s(8),
            }}
          >
            {eq.customPresets.map((preset) => {
              const active = eq.selectedCustomId === preset.id
              return (
                <Pressable
                  key={preset.id}
                  onPress={() => {
                    void eq.handleCustomPreset(preset)
                  }}
                  onLongPress={() => {
                    void eq.handleDeleteCustom(preset.id)
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={{
                    width: '47%',
                    flexGrow: 1,
                    paddingVertical: s(9),
                    paddingHorizontal: s(11),
                    borderRadius: s(12),
                    backgroundColor: active ? palette.accent : palette.chip,
                  }}
                >
                  <Text
                    size={13}
                    color={active ? palette.accentFg : palette.fg}
                    numberOfLines={1}
                    style={{ fontWeight: active ? '600' : '400' }}
                  >
                    {preset.name}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </Section>
      ) : null}

      {eq.showSaveInput ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: s(8),
            marginHorizontal: s(14),
            marginTop: s(8),
          }}
        >
          <View
            style={{
              flex: 1,
              height: s(36),
              borderRadius: s(10),
              paddingHorizontal: s(10),
              justifyContent: 'center',
              backgroundColor: palette.chip,
            }}
          >
            <TextInput
              value={eq.newName}
              onChangeText={eq.setNewName}
              placeholder={t('setting_equalizer_custom_name_placeholder')}
              placeholderTextColor={palette.fg2}
              style={{ fontSize: s(13), padding: 0, color: palette.fg }}
            />
          </View>
          <Chip
            label="保存"
            active
            onPress={() => {
              void eq.handleSaveCustom()
            }}
          />
        </View>
      ) : (
        <Pressable
          onPress={() => {
            eq.setShowSaveInput(true)
          }}
          accessibilityRole="button"
          style={{ marginHorizontal: s(14), marginTop: s(8), paddingVertical: s(8) }}
        >
          <Text size={12} color={palette.accent} style={{ fontWeight: '500' }}>
            {t('setting_equalizer_custom')}
          </Text>
        </Pressable>
      )}

      <Section>
        <Row
          label={t('setting_audiofx_bass')}
          value={`${Math.round(fx.config.bass.strength / 10)}%`}
          right={
            <AkSwitch
              value={fx.config.bass.enabled}
              onChange={(next) => {
                fx.toggle('bass', next)
              }}
            />
          }
        />
        <FxSliderRow
          label="强度"
          value={`${Math.round(fx.config.bass.strength / 10)}%`}
          min={0}
          max={1000}
          step={10}
          sliderValue={fx.config.bass.strength}
          onSlider={(next) => {
            const strength = Math.round(next)
            fx.patch('bass', { strength }, () => {
              setBassStrength(strength)
            })
          }}
        />

        <Row
          label={t('setting_audiofx_stereo')}
          value={`${Math.round(fx.config.virtualizer.strength / 10)}%`}
          right={
            <AkSwitch
              value={fx.config.virtualizer.enabled}
              onChange={(next) => {
                fx.toggle('virtualizer', next)
              }}
            />
          }
        />
        <FxSliderRow
          label="宽度"
          value={`${Math.round(fx.config.virtualizer.strength / 10)}%`}
          min={0}
          max={1000}
          step={10}
          sliderValue={fx.config.virtualizer.strength}
          onSlider={(next) => {
            const strength = Math.round(next)
            fx.patch('virtualizer', { strength }, () => {
              setVirtualizerStrength(strength)
            })
          }}
        />

        <Row
          label={t('setting_audiofx_loudness')}
          value={`${(fx.config.loudness.gain / 100).toFixed(1)}dB`}
          right={
            <AkSwitch
              value={fx.config.loudness.enabled}
              onChange={(next) => {
                fx.toggle('loudness', next)
              }}
            />
          }
        />
        <FxSliderRow
          label="增益"
          value={`${(fx.config.loudness.gain / 100).toFixed(1)}dB`}
          min={0}
          max={1200}
          step={100}
          sliderValue={fx.config.loudness.gain}
          onSlider={(next) => {
            fx.patch('loudness', { gain: Math.round(next) })
          }}
        />

        <Row
          label={t('setting_audiofx_preset')}
          value={
            fx.reverbPresets.names[fx.reverbPresets.values.indexOf(fx.config.reverb.preset)] ??
            t('setting_audiofx_no_preset')
          }
          right={
            <AkSwitch
              value={fx.config.reverb.enabled}
              onChange={(next) => {
                fx.toggle('reverb', next)
              }}
            />
          }
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            paddingHorizontal: s(14),
            paddingBottom: s(12),
            gap: s(8),
          }}
        >
          {fx.reverbPresets.values.map((presetValue, index) => (
            <Chip
              key={presetValue}
              label={fx.reverbPresets.names[index] ?? String(presetValue)}
              active={fx.config.reverb.preset === presetValue}
              onPress={() => {
                fx.toggle('reverb', true)
                fx.patch('reverb', { preset: presetValue })
              }}
            />
          ))}
        </ScrollView>
      </Section>

      <Pressable
        onPress={() => {
          void eq.handlePreset(0)
          fx.handleReset()
        }}
        accessibilityRole="button"
        style={{ alignItems: 'center', paddingVertical: s(14) }}
      >
        <Text size={13} color={palette.fg2}>
          {t('setting_audiofx_reset')}
        </Text>
      </Pressable>
    </ScrollView>
  )
})
