import { memo, useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import Text from '@/components/common/Text'
import { useI18n } from '@/lang/i18n'
import { useAk } from '../../prts/useAk'
import AkSwitch from '../../prts/AkSwitch'
import Halftone from '../../prts/Halftone'
import BandColumns from './components/BandColumns'
import PresetGrid from './components/PresetGrid'
import Cell, { BOARD_PAD, CHIP_H } from './components/Cell'
import AkSlider from './components/AkSlider'
import PresetPane from './components/PresetPane'
import useEqualizer, { STEP } from './useEqualizer'
import useAudioFx from './useAudioFx'
import {
  setBassStrength,
  setVirtualizerStrength,
  setLoudnessGain,
  setReverbPreset,
} from '@/utils/audioFx'

type CellKind = 'preset' | 'band' | 'bass' | 'stereo' | 'loudness' | 'reverb'

const PANE_H = 84
const DRAWER_H = 122

const KIND_META: Record<CellKind, string> = {
  preset: '01',
  band: '02',
  bass: '03',
  stereo: '04',
  loudness: '05',
  reverb: '06',
}

const pad2 = (n: number): string => String(n).padStart(2, '0')

const dbLabel = (level: number): string => {
  const db = level / 100
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`
}

const PaneHead = memo(({ label, en, right }: { label: string; en?: string; right?: string }) => {
  const { ak, s } = useAk()

  return (
    <View style={{ height: s(15), flexDirection: 'row', alignItems: 'baseline', gap: s(6) }}>
      <Text size={11} color={ak.fgSecondary} numberOfLines={1} style={{ fontWeight: '700' }}>
        {label}
      </Text>
      {en ? (
        <Text
          size={8}
          color={ak.fgSubtle}
          numberOfLines={1}
          style={{
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(8) * 0.16,
            textTransform: 'uppercase',
          }}
        >
          {en}
        </Text>
      ) : null}
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
      {right ? (
        <Text
          size={11}
          color={ak.accent}
          numberOfLines={1}
          style={{ fontFamily: 'monospace', fontWeight: '700' }}
        >
          {right}
        </Text>
      ) : null}
    </View>
  )
})

const Mini = memo(
  ({ en, on, right, bottom }: { en: string; on: boolean; right?: boolean; bottom?: boolean }) => {
    const { ak, s } = useAk()

    return (
      <View
        style={{
          flexGrow: 1,
          flexShrink: 1,
          flexBasis: 0,
          flexDirection: 'row',
          paddingVertical: s(7),
          paddingLeft: s(7),
          borderLeftWidth: right ? StyleSheet.hairlineWidth : 0,
          borderLeftColor: ak.borderSubtle,
          borderTopWidth: bottom ? StyleSheet.hairlineWidth : 0,
          borderTopColor: ak.borderSubtle,
        }}
      >
        <View
          style={{
            width: s(2),
            height: s(18),
            marginRight: s(7),
            backgroundColor: on ? ak.accent : ak.switchOff,
          }}
        />
        <View
          style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, justifyContent: 'center', gap: s(5) }}
        >
          <Text
            size={8}
            color={ak.fgSubtle}
            numberOfLines={1}
            style={{
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(8) * 0.16,
              textTransform: 'uppercase',
            }}
          >
            {en}
          </Text>
          <Text
            size={9}
            color={on ? ak.accent : ak.fgSubtle}
            numberOfLines={1}
            style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(9) * 0.14 }}
          >
            {on ? 'ON' : 'OFF'}
          </Text>
        </View>
      </View>
    )
  }
)

interface ModuleProps {
  en: string
  value: string
  pct: number
  on: boolean
  onToggle: () => void
  onSwitch: (value: boolean) => void
}

const ModuleBody = memo(({ en, value, pct, on, onToggle, onSwitch }: ModuleProps) => {
  const { ak, s } = useAk()

  return (
    <View style={{ paddingHorizontal: s(BOARD_PAD), paddingBottom: s(9) }}>
      <View style={{ height: s(21), flexDirection: 'row', alignItems: 'center', gap: s(7) }}>
        <Pressable
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityLabel={en}
          style={{
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 0,
            height: '100%',
            flexDirection: 'row',
            alignItems: 'center',
            gap: s(7),
          }}
        >
          <Text
            size={8}
            color={ak.fgSubtle}
            numberOfLines={1}
            style={{
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(8) * 0.16,
              textTransform: 'uppercase',
            }}
          >
            {en}
          </Text>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
          <Text
            size={15}
            color={on ? ak.accent : ak.fgSubtle}
            numberOfLines={1}
            style={{
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(15) * 0.01,
              flexShrink: 1,
            }}
          >
            {value}
          </Text>
        </Pressable>
        <AkSwitch size="sm" value={on} onChange={onSwitch} />
      </View>
      <View
        style={{ height: s(2), marginTop: s(6), backgroundColor: ak.surface2, overflow: 'hidden' }}
      >
        <View
          style={{
            height: s(2),
            width: `${Math.max(0, Math.min(100, pct))}%`,
            backgroundColor: on ? ak.accent : ak.switchOff,
          }}
        />
      </View>
    </View>
  )
})

export default memo(() => {
  const t = useI18n()
  const { ak, s } = useAk()

  const eq = useEqualizer()
  const fx = useAudioFx()

  const [openKind, setOpenKind] = useState<CellKind | null>(null)

  const eqReady = eq.status === 'ready'
  const { config, reverbPresets } = fx

  const bandMeta = `${pad2(eq.bands)} BAND · ±${(eq.range[1] / 100).toFixed(1)} dB · ${(STEP / 100).toFixed(1)} STEP`

  const reverbIndex = reverbPresets.values.indexOf(config.reverb.preset)
  const reverbName =
    reverbIndex >= 0 && reverbPresets.names[reverbIndex] != null
      ? reverbPresets.names[reverbIndex]
      : (reverbPresets.names[0] ?? '--')

  const revPct =
    reverbPresets.values.length > 1 && reverbIndex >= 0
      ? (reverbIndex / (reverbPresets.values.length - 1)) * 100
      : reverbIndex >= 0
        ? 100
        : 0

  const toggleCell = useCallback((kind: CellKind) => {
    setOpenKind((prev) => (prev === kind ? null : kind))
  }, [])

  const drawer = useSharedValue(0)
  const drawerTarget = openKind == null ? 0 : s(DRAWER_H)
  useEffect(() => {
    drawer.value = withTiming(drawerTarget, {
      duration: openKind == null ? 240 : 260,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.System,
    })
  }, [drawerTarget, openKind, drawer])
  const drawerStyle = useAnimatedStyle(() => ({ height: drawer.value }))

  const handleReset = useCallback(() => {
    void eq.handlePreset(0)
    fx.handleReset()
  }, [eq.handlePreset, fx.handleReset])

  const bandHint =
    eq.status === 'unsupported'
      ? t('setting_equalizer_not_supported')
      : t('setting_equalizer_play_hint')

  const openIndex = openKind ? KIND_META[openKind] : ''
  const openName = openKind
    ? openKind === 'preset'
      ? t('setting_equalizer_preset')
      : openKind === 'band'
        ? t('setting_equalizer_band')
        : openKind === 'bass'
          ? t('setting_audiofx_bass')
          : openKind === 'stereo'
            ? t('setting_audiofx_stereo')
            : openKind === 'loudness'
              ? t('setting_audiofx_loudness')
              : t('setting_audiofx_reverb')
    : ''

  if (eq.status === 'loading' || fx.status === 'loading') {
    return (
      <Text size={13} color={ak.fgMuted} style={{ textAlign: 'center', paddingVertical: s(16) }}>
        {eq.status === 'loading' ? t('setting_equalizer_loading') : t('setting_audiofx_loading')}
      </Text>
    )
  }

  const pane = { height: s(PANE_H), flexDirection: 'column' as const }

  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ak.border,
          backgroundColor: ak.tile,
        }}
      >
        <View
          style={{
            flexGrow: 0,
            flexShrink: 1,
            flexBasis: '46%',
            minWidth: s(150),
            flexDirection: 'row',
            overflow: 'hidden',
          }}
        >
          <View
            pointerEvents="none"
            style={{ position: 'absolute', right: 0, top: 0, bottom: 0, overflow: 'hidden' }}
          >
            <Halftone size={3} gap={2} opacity={0.16} />
          </View>
          <View style={{ width: s(2), backgroundColor: eq.enabled ? ak.accent : ak.switchOff }} />
          <View
            style={{
              flexGrow: 1,
              flexShrink: 1,
              flexBasis: 0,
              paddingVertical: s(11),
              paddingLeft: s(10),
              paddingRight: s(7),
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(6) }}>
              <Text
                size={32}
                color={eq.enabled ? ak.accent : ak.fgSubtle}
                numberOfLines={1}
                allowFontScaling={false}
                style={{
                  flexShrink: 0,
                  flexGrow: 0,
                  minWidth: s(44),
                  fontFamily: 'monospace',
                  fontWeight: '800',
                  letterSpacing: s(32) * 0.04,
                  includeFontPadding: false,
                }}
              >
                EQ
              </Text>
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
              <View style={{ flexShrink: 0 }}>
                <AkSwitch value={eq.enabled} onChange={eq.handleToggle} disabled={!eqReady} />
              </View>
            </View>
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: s(6), marginTop: s(3) }}
            >
              <View
                style={{
                  paddingHorizontal: s(4),
                  paddingVertical: s(2),
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: eq.enabled ? ak.accent : ak.border,
                  backgroundColor: eq.enabled ? ak.accent : 'transparent',
                }}
              >
                <Text
                  size={8}
                  color={eq.enabled ? ak.accentFg : ak.fgSecondary}
                  style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(8) * 0.16 }}
                >
                  {eq.enabled ? 'ON' : 'OFF'}
                </Text>
              </View>
              <Text
                size={13}
                color={ak.fg}
                numberOfLines={1}
                style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, fontWeight: '800' }}
              >
                {eqReady && eq.presetName ? eq.presetName : '--'}
              </Text>
            </View>
            <Text
              size={8}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                marginTop: s(5),
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8) * 0.1,
              }}
            >
              {bandMeta}
            </Text>
          </View>
        </View>

        <View
          style={{
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 0,
            borderLeftWidth: StyleSheet.hairlineWidth,
            borderLeftColor: ak.borderSubtle,
          }}
        >
          <View style={{ flexGrow: 1, flexDirection: 'row' }}>
            <Mini en="bass" on={config.bass.enabled} />
            <Mini en="stereo" on={config.virtualizer.enabled} right />
          </View>
          <View style={{ flexGrow: 1, flexDirection: 'row' }}>
            <Mini en="loudness" on={config.loudness.enabled} bottom />
            <Mini en="reverb" on={config.reverb.enabled} right bottom />
          </View>
        </View>
      </View>

      <View
        style={{
          marginTop: s(9),
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ak.border,
          backgroundColor: ak.tile,
        }}
      >
        <Cell
          full
          index={KIND_META.preset}
          en="preset"
          name={t('setting_equalizer_preset')}
          meta={pad2(eq.presets.length)}
          active={eq.presets.length > 0 && (eq.selectedPreset >= 0 || eq.selectedCustomId != null)}
          open={openKind === 'preset'}
          onToggle={() => {
            toggleCell('preset')
          }}
        >
          <View style={{ paddingHorizontal: s(BOARD_PAD), paddingBottom: s(9) }}>
            {eqReady ? (
              <PresetGrid
                presets={eq.presets}
                selected={eq.selectedPreset}
                columns={3}
                chipHeight={CHIP_H}
                onSelect={(index) => {
                  void eq.handlePreset(index)
                  setOpenKind('preset')
                }}
              />
            ) : (
              <View style={{ minHeight: s(56), justifyContent: 'center' }}>
                <Text size={12} color={ak.fgMuted} numberOfLines={2}>
                  {bandHint}
                </Text>
              </View>
            )}
          </View>
        </Cell>

        <Cell
          full
          index={KIND_META.band}
          en="band"
          name={t('setting_equalizer_band')}
          meta={pad2(eq.bands)}
          active={eqReady && eq.levels.some((v) => v !== 0)}
          open={openKind === 'band'}
          onToggle={() => {
            toggleCell('band')
          }}
        >
          <View style={{ paddingHorizontal: s(8), paddingBottom: s(6) }}>
            {eqReady ? (
              <View style={{ opacity: eq.enabled ? 1 : 0.42 }}>
                <BandColumns
                  freqs={eq.freqs}
                  levels={eq.levels}
                  range={eq.range}
                  step={STEP}
                  onChange={eq.handleBandChange}
                />
              </View>
            ) : (
              <View style={{ minHeight: s(72), justifyContent: 'center', paddingHorizontal: s(4) }}>
                <Text size={12} color={ak.fgMuted} numberOfLines={2}>
                  {bandHint}
                </Text>
                {eq.status === 'error' ? (
                  <Pressable
                    onPress={() => {
                      void eq.retry()
                    }}
                    accessibilityRole="button"
                    style={{
                      alignSelf: 'flex-start',
                      marginTop: s(8),
                      paddingHorizontal: s(12),
                      paddingVertical: s(6),
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: ak.accent,
                    }}
                  >
                    <Text size={12} color={ak.accent} style={{ fontWeight: '700' }}>
                      {t('setting_equalizer_retry')}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>
        </Cell>

        <View style={{ flexDirection: 'row' }}>
          <Cell
            index={KIND_META.bass}
            name={t('setting_audiofx_bass')}
            active={config.bass.enabled}
            open={openKind === 'bass'}
            onToggle={() => {
              toggleCell('bass')
            }}
          >
            <ModuleBody
              en="bass"
              value={`${Math.round(config.bass.strength / 10)} %`}
              pct={config.bass.strength / 10}
              on={config.bass.enabled}
              onToggle={() => {
                toggleCell('bass')
              }}
              onSwitch={(v) => {
                fx.toggle('bass', v)
              }}
            />
          </Cell>
          <Cell
            right
            index={KIND_META.stereo}
            name={t('setting_audiofx_stereo')}
            active={config.virtualizer.enabled}
            open={openKind === 'stereo'}
            onToggle={() => {
              toggleCell('stereo')
            }}
          >
            <ModuleBody
              en="stereo"
              value={`${Math.round(config.virtualizer.strength / 10)} %`}
              pct={config.virtualizer.strength / 10}
              on={config.virtualizer.enabled}
              onToggle={() => {
                toggleCell('stereo')
              }}
              onSwitch={(v) => {
                fx.toggle('virtualizer', v)
              }}
            />
          </Cell>
        </View>

        <View style={{ flexDirection: 'row' }}>
          <Cell
            last
            index={KIND_META.loudness}
            name={t('setting_audiofx_loudness')}
            active={config.loudness.enabled}
            open={openKind === 'loudness'}
            onToggle={() => {
              toggleCell('loudness')
            }}
          >
            <ModuleBody
              en="loudness"
              value={`${(config.loudness.gain / 100).toFixed(1)} dB`}
              pct={config.loudness.gain / 12}
              on={config.loudness.enabled}
              onToggle={() => {
                toggleCell('loudness')
              }}
              onSwitch={(v) => {
                fx.toggle('loudness', v)
              }}
            />
          </Cell>
          <Cell
            right
            last
            index={KIND_META.reverb}
            name={t('setting_audiofx_reverb')}
            active={config.reverb.enabled}
            open={openKind === 'reverb'}
            onToggle={() => {
              toggleCell('reverb')
            }}
          >
            <ModuleBody
              en="reverb"
              value={reverbName}
              pct={revPct}
              on={config.reverb.enabled}
              onToggle={() => {
                toggleCell('reverb')
              }}
              onSwitch={(v) => {
                fx.toggle('reverb', v)
              }}
            />
          </Cell>
        </View>
      </View>

      <Animated.View style={[{ overflow: 'hidden' }, drawerStyle]}>
        <View
          accessibilityLiveRegion="polite"
          style={{
            height: s(DRAWER_H),
            borderWidth: StyleSheet.hairlineWidth,
            borderTopWidth: 0,
            borderColor: ak.border,
            backgroundColor: ak.tile,
            paddingTop: s(7),
            paddingHorizontal: s(10),
            paddingBottom: s(9),
          }}
        >
          <View style={{ height: s(16), flexDirection: 'row', alignItems: 'center', gap: s(7) }}>
            <View style={{ width: s(2), height: s(12), backgroundColor: ak.accent }} />
            <Text
              size={9}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                width: s(14),
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(9) * 0.08,
              }}
            >
              {openIndex}
            </Text>
            <Text size={12} color={ak.fg} numberOfLines={1} style={{ fontWeight: '700' }}>
              {openName}
            </Text>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
            <Text
              size={8}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8) * 0.16,
                textTransform: 'uppercase',
              }}
            >
              param
            </Text>
          </View>

          <View style={{ height: s(PANE_H), marginTop: s(6) }}>
            {openKind === 'preset' ? (
              <View style={pane}>
                <PaneHead
                  label={t('setting_equalizer_custom')}
                  en="custom"
                  right={pad2(eq.customPresets.length)}
                />
                <View style={{ marginTop: s(4), flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
                  <PresetPane
                    presets={eq.customPresets}
                    selectedId={eq.selectedCustomId}
                    saving={eq.showSaveInput}
                    name={eq.newName}
                    placeholder={t('setting_equalizer_custom_name_placeholder')}
                    saveLabel={t('setting_equalizer_save')}
                    cancelLabel={t('setting_equalizer_cancel')}
                    startLabel={t('setting_equalizer_save_current')}
                    onSelect={(cp) => {
                      void eq.handleCustomPreset(cp)
                    }}
                    onDelete={(id) => {
                      void eq.handleDeleteCustom(id)
                    }}
                    onStart={() => {
                      eq.setShowSaveInput(true)
                    }}
                    onChangeName={eq.setNewName}
                    onSave={() => {
                      void eq.handleSaveCustom()
                    }}
                    onCancel={() => {
                      eq.setShowSaveInput(false)
                      eq.setNewName('')
                    }}
                  />
                </View>
              </View>
            ) : null}

            {openKind === 'band' ? (
              <View style={pane}>
                <PaneHead
                  label={t('setting_equalizer_band')}
                  en="fine"
                  right={`${STEP / 100} dB`}
                />
                <View
                  style={{
                    marginTop: s(4),
                    flexGrow: 1,
                    flexShrink: 1,
                    flexBasis: 0,
                    flexDirection: 'row',
                    gap: s(4),
                  }}
                >
                  {eq.freqs.map((label, i) => (
                    <View
                      key={`${label}-${i}`}
                      style={{
                        flexGrow: 1,
                        flexShrink: 1,
                        flexBasis: 0,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: ak.borderSubtle,
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: s(3),
                      }}
                    >
                      <Text
                        size={8}
                        color={ak.fgSubtle}
                        numberOfLines={1}
                        style={{
                          fontFamily: 'monospace',
                          fontWeight: '700',
                          letterSpacing: s(8) * 0.06,
                        }}
                      >
                        {label}
                      </Text>
                      <Text
                        size={11}
                        color={ak.accent}
                        numberOfLines={1}
                        style={{ fontFamily: 'monospace', fontWeight: '700' }}
                      >
                        {dbLabel(eq.levels[i] ?? 0)}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: s(3) }}>
                        <Pressable
                          onPress={() => {
                            eq.handleBandChange(i, (eq.levels[i] ?? 0) - STEP)
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`${label} -`}
                          style={{
                            width: s(19),
                            height: s(15),
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: ak.border,
                          }}
                        >
                          <Text size={10} color={ak.fgSecondary} style={{ fontWeight: '700' }}>
                            −
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            eq.handleBandChange(i, (eq.levels[i] ?? 0) + STEP)
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`${label} +`}
                          style={{
                            width: s(19),
                            height: s(15),
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: ak.border,
                          }}
                        >
                          <Text size={10} color={ak.fgSecondary} style={{ fontWeight: '700' }}>
                            +
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {openKind === 'bass' ? (
              <View style={pane}>
                <PaneHead
                  label={t('setting_audiofx_strength')}
                  en="strength"
                  right={`${Math.round(config.bass.strength / 10)} %`}
                />
                <View
                  style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, justifyContent: 'center' }}
                >
                  <AkSlider
                    value={config.bass.strength}
                    min={0}
                    max={1000}
                    step={10}
                    label={t('setting_audiofx_bass')}
                    valueText={`${Math.round(config.bass.strength / 10)} %`}
                    onChange={(v) => {
                      const strength = Math.round(v)
                      fx.patch('bass', { strength }, () => setBassStrength(strength))
                    }}
                    onRelease={fx.persist}
                  />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text
                    size={8}
                    color={ak.fgSubtle}
                    style={{ fontFamily: 'monospace', fontWeight: '700' }}
                  >
                    0
                  </Text>
                  <Text
                    size={8}
                    color={ak.fgSubtle}
                    style={{ fontFamily: 'monospace', fontWeight: '700' }}
                  >
                    100
                  </Text>
                </View>
              </View>
            ) : null}

            {openKind === 'stereo' ? (
              <View style={pane}>
                <PaneHead
                  label={t('setting_audiofx_strength')}
                  en="strength"
                  right={`${Math.round(config.virtualizer.strength / 10)} %`}
                />
                <View
                  style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, justifyContent: 'center' }}
                >
                  <AkSlider
                    value={config.virtualizer.strength}
                    min={0}
                    max={1000}
                    step={10}
                    label={t('setting_audiofx_stereo')}
                    valueText={`${Math.round(config.virtualizer.strength / 10)} %`}
                    onChange={(v) => {
                      const strength = Math.round(v)
                      fx.patch('virtualizer', { strength }, () => setVirtualizerStrength(strength))
                    }}
                    onRelease={fx.persist}
                  />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text
                    size={8}
                    color={ak.fgSubtle}
                    style={{ fontFamily: 'monospace', fontWeight: '700' }}
                  >
                    0
                  </Text>
                  <Text
                    size={8}
                    color={ak.fgSubtle}
                    style={{ fontFamily: 'monospace', fontWeight: '700' }}
                  >
                    100
                  </Text>
                </View>
              </View>
            ) : null}

            {openKind === 'loudness' ? (
              <View style={pane}>
                <PaneHead
                  label={t('setting_audiofx_gain')}
                  en="gain"
                  right={`${(config.loudness.gain / 100).toFixed(1)} dB`}
                />
                <View
                  style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, justifyContent: 'center' }}
                >
                  <AkSlider
                    value={config.loudness.gain}
                    min={0}
                    max={1200}
                    step={50}
                    label={t('setting_audiofx_loudness')}
                    valueText={`${(config.loudness.gain / 100).toFixed(1)} dB`}
                    onChange={(v) => {
                      const gain = Math.round(v / 50) * 50
                      fx.patch('loudness', { gain }, () => setLoudnessGain(gain))
                    }}
                    onRelease={fx.persist}
                  />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text
                    size={8}
                    color={ak.fgSubtle}
                    style={{ fontFamily: 'monospace', fontWeight: '700' }}
                  >
                    0.0
                  </Text>
                  <Text
                    size={8}
                    color={ak.fgSubtle}
                    style={{ fontFamily: 'monospace', fontWeight: '700' }}
                  >
                    12.0 dB
                  </Text>
                </View>
              </View>
            ) : null}

            {openKind === 'reverb' ? (
              <View style={pane}>
                <PaneHead label={t('setting_audiofx_preset')} en="room" right={reverbName} />
                <View
                  style={{ marginTop: s(4), flexDirection: 'row', gap: s(4) }}
                  accessibilityRole="radiogroup"
                >
                  {reverbPresets.names.length > 0 ? (
                    reverbPresets.names.map((name, i) => {
                      const value = reverbPresets.values[i]
                      const active = value === config.reverb.preset
                      return (
                        <Pressable
                          key={`${value}-${i}`}
                          onPress={() => {
                            fx.patch('reverb', { preset: value }, () => setReverbPreset(value))
                            fx.persist()
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
                          accessibilityLabel={name}
                          style={{
                            flexGrow: 1,
                            flexShrink: 1,
                            flexBasis: 0,
                            height: s(CHIP_H),
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: active ? ak.accent : ak.border,
                            backgroundColor: active ? ak.accent : 'transparent',
                          }}
                        >
                          <Text
                            size={11}
                            color={active ? ak.accentFg : ak.fgSecondary}
                            numberOfLines={1}
                            style={{ fontWeight: active ? '700' : '400' }}
                          >
                            {name}
                          </Text>
                        </Pressable>
                      )
                    })
                  ) : (
                    <Text size={11} color={ak.fgSubtle} numberOfLines={1}>
                      {t('setting_audiofx_no_preset')}
                    </Text>
                  )}
                </View>
              </View>
            ) : null}
          </View>
        </View>
      </Animated.View>

      <Pressable
        onPress={handleReset}
        accessibilityRole="button"
        accessibilityLabel={t('setting_audiofx_reset')}
        style={({ pressed }) => ({
          marginTop: s(10),
          height: s(42),
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: s(9),
          borderWidth: StyleSheet.hairlineWidth,
          borderStyle: 'dashed',
          borderColor: pressed ? ak.accent : ak.border,
          backgroundColor: pressed ? ak.accentSubtle : 'transparent',
        })}
      >
        <Text
          size={8}
          color={ak.fgSubtle}
          numberOfLines={1}
          style={{
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(8) * 0.16,
            textTransform: 'uppercase',
          }}
        >
          reset
        </Text>
        <Text size={12} color={ak.fgSecondary} numberOfLines={1} style={{ fontWeight: '700' }}>
          {t('setting_audiofx_reset')}
        </Text>
      </Pressable>

      {fx.supported ? null : (
        <View style={{ marginTop: s(9), flexDirection: 'row', alignItems: 'center', gap: s(7) }}>
          <View style={{ width: s(2), height: s(10), backgroundColor: ak.fgSubtle }} />
          <Text size={10} color={ak.fgSubtle} style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
            {t('setting_audiofx_need_package')}
          </Text>
        </View>
      )}
    </View>
  )
})
