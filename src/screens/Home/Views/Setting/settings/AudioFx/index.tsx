import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { View, Switch, TouchableOpacity } from 'react-native'

import Section from '../../components/Section'
import Slider from '@/components/common/Slider'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang/i18n'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import {
  isSupported,
  loadAudioFxConfig,
  saveAudioFxConfig,
  getPlayerSessionId,
  setSessionId,
  setBassEnabled,
  setBassStrength,
  setVirtualizerEnabled,
  setVirtualizerStrength,
  setLoudnessEnabled,
  setLoudnessGain,
  setReverbEnabled,
  setReverbPreset,
  getReverbPresets,
  applySavedAudioFx,
} from '@/utils/audioFx'
import { onStateChange } from '@/plugins/player'
import type { AudioFxConfig } from '@/utils/audioFx'
import { logError } from '@/utils/audioFxLog'

const DEFAULT_CONFIG: AudioFxConfig = {
  bass: { enabled: false, strength: 0 },
  virtualizer: { enabled: false, strength: 0 },
  loudness: { enabled: false, gain: 0 },
  reverb: { enabled: false, preset: 0 },
}

type Status = 'loading' | 'ready' | 'error' | 'unsupported'

type AudioFxStyles = Record<string, any>

const SliderRow = memo(
  ({
    styles,
    valueText,
    min,
    max,
    step,
    value,
    onChange,
    onComplete,
  }: {
    styles: AudioFxStyles
    valueText: string
    min: number
    max: number
    step: number
    value: number
    onChange: (v: number) => void
    onComplete?: () => void
  }) => (
    <View style={styles.sliderRow}>
      <Slider
        minimumValue={min}
        maximumValue={max}
        step={step}
        value={value}
        onValueChange={onChange}
        onSlidingComplete={onComplete}
      />
      <Text style={styles.sliderVal}>{valueText}</Text>
    </View>
  )
)

const Module = memo(
  ({
    styles,
    title,
    desc,
    enabled,
    onToggle,
    children,
  }: {
    styles: AudioFxStyles
    title: string
    desc?: string
    enabled: boolean
    onToggle: (v: boolean) => void
    children?: ReactNode
  }) => (
    <View style={styles.module}>
      <View style={styles.moduleHeader}>
        <Text style={styles.moduleTitle}>{title}</Text>
        <Switch
          value={enabled}
          onValueChange={onToggle}
          thumbColor={enabled ? '#fff' : '#f4f3f4'}
        />
      </View>
      {desc ? <Text style={styles.moduleDesc}>{desc}</Text> : null}
      {enabled && children ? <View style={styles.moduleBody}>{children}</View> : null}
    </View>
  )
)

export default memo(({ showTitle = true }: { showTitle?: boolean }) => {
  const t = useI18n()
  const theme = useTheme()

  const [status, setStatus] = useState<Status>('loading')
  const [config, setConfig] = useState<AudioFxConfig>({ ...DEFAULT_CONFIG })
  const [reverbPresets, setReverbPresets] = useState<{ names: string[]; values: number[] }>({
    names: [],
    values: [],
  })

  const cfgRef = useRef<AudioFxConfig>(config)
  const setCfg = useCallback((next: AudioFxConfig) => {
    cfgRef.current = next
    setConfig(next)
  }, [])
  const persist = useCallback(() => {
    void saveAudioFxConfig(cfgRef.current)
  }, [])

  const applyConfigToNative = useCallback((cfg: AudioFxConfig) => {
    try {
      setBassEnabled(cfg.bass.enabled)
      if (cfg.bass.enabled) setBassStrength(cfg.bass.strength)
      setVirtualizerEnabled(cfg.virtualizer.enabled)
      if (cfg.virtualizer.enabled) setVirtualizerStrength(cfg.virtualizer.strength)
      setLoudnessEnabled(cfg.loudness.enabled)
      if (cfg.loudness.enabled) setLoudnessGain(cfg.loudness.gain)
      setReverbEnabled(cfg.reverb.enabled)
      if (cfg.reverb.enabled) setReverbPreset(cfg.reverb.preset)
    } catch (e) {
      logError(
        `fx_apply_failed stage=native_push reason=${e instanceof Error ? e.message : String(e ?? 'unknown')}`
      )
    }
  }, [])

  const patch = useCallback(
    <K extends keyof AudioFxConfig>(
      key: K,
      value: Partial<AudioFxConfig[K]>,
      native?: () => void
    ) => {
      setCfg({ ...cfgRef.current, [key]: { ...cfgRef.current[key], ...value } })
      try {
        native?.()
      } catch {}
    },
    [setCfg]
  )

  const toggle = useCallback(
    (key: keyof AudioFxConfig, enabled: boolean) => {
      patch(key, { enabled } as any, () => {
        const current = cfgRef.current
        switch (key) {
          case 'bass':
            setBassEnabled(enabled)
            if (enabled) setBassStrength(current.bass.strength)
            break
          case 'virtualizer':
            setVirtualizerEnabled(enabled)
            if (enabled) setVirtualizerStrength(current.virtualizer.strength)
            break
          case 'loudness':
            setLoudnessEnabled(enabled)
            if (enabled) setLoudnessGain(current.loudness.gain)
            break
          case 'reverb':
            setReverbEnabled(enabled)
            if (enabled) setReverbPreset(current.reverb.preset)
            break
        }
      })
      persist()
    },
    [patch, persist]
  )

  const supported = isSupported()

  const init = useCallback(async () => {
    setStatus('loading')
    try {
      const cfg = await loadAudioFxConfig()
      const presets = await getReverbPresets()
      setCfg(cfg)
      setReverbPresets(presets)
      setStatus('ready')
      if (isSupported()) {
        const sid = await getPlayerSessionId()
        if (sid > 0) setSessionId(sid)
        applyConfigToNative(cfg)
      }
    } catch (e: any) {
      logError(`fx_init_failed stage=config_load reason=${e?.message ?? 'unknown'}`)
      setStatus('ready')
    }
  }, [applyConfigToNative, setCfg])

  useEffect(() => {
    void init()
    const unsub = onStateChange((state) => {
      if (state === 'Playing' || state === 'Paused') {
        void applySavedAudioFx()
      }
    })
    return () => {
      unsub()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init])

  const handleReset = useCallback(() => {
    const next = { ...DEFAULT_CONFIG }
    setCfg(next)
    persist()
    applyConfigToNative(next)
  }, [setCfg, persist, applyConfigToNative])

  const styles = useMemo(
    () =>
      createStyle({
        hint: {
          fontSize: 13,
          color: theme['c-font-label'],
          paddingVertical: 16,
          textAlign: 'center',
        },
        banner: {
          fontSize: 12,
          color: theme['c-font-label'],
          backgroundColor: theme['c-primary-alpha-500'],
          borderRadius: 8,
          paddingVertical: 8,
          paddingHorizontal: 12,
          marginBottom: 12,
        },
        module: {
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: theme['c-border-background'],
        },
        moduleHeader: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        },
        moduleTitle: {
          fontSize: 14,
          color: theme['c-font'],
        },
        moduleDesc: {
          fontSize: 12,
          color: theme['c-font-label'],
          marginTop: 4,
        },
        moduleBody: {
          marginTop: 12,
        },
        sliderRow: {
          flexDirection: 'row',
          alignItems: 'center',
        },
        sliderVal: {
          width: 64,
          fontSize: 12,
          color: theme['c-font-label'],
          textAlign: 'right',
        },
        presetWrap: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          marginTop: 4,
        },
        presetCell: {
          width: '23%',
          paddingVertical: 9,
          borderRadius: 8,
          marginBottom: 10,
          backgroundColor: theme['c-primary-alpha-800'],
          alignItems: 'center',
          justifyContent: 'center',
        },
        presetActive: {
          backgroundColor: theme['c-primary'],
        },
        presetText: {
          fontSize: 12,
          color: theme['c-primary-font'],
        },
        presetTextActive: {
          color: '#fff',
        },
        resetBtn: {
          marginTop: 8,
          alignSelf: 'flex-end',
          paddingHorizontal: 16,
          paddingVertical: 6,
          borderRadius: 14,
          backgroundColor: theme['c-primary-alpha-800'],
        },
        resetText: {
          color: theme['c-primary-font'],
          fontSize: 13,
        },
      }),
    [theme]
  )

  return (
    <Section title={t('setting_audiofx')} sectionId="setting_audiofx" showTitle={showTitle}>
      <View>
        {!supported && <Text style={styles.banner}>{t('setting_audiofx_need_package')}</Text>}
        {status === 'loading' && <Text style={styles.hint}>{t('setting_audiofx_loading')}</Text>}

        {status !== 'loading' && (
          <View>
            <Module
              styles={styles}
              title={t('setting_audiofx_bass')}
              enabled={config.bass.enabled}
              onToggle={(v) => toggle('bass', v)}
            >
              <SliderRow
                styles={styles}
                valueText={`${Math.round(config.bass.strength / 10)}%`}
                min={0}
                max={1000}
                step={10}
                value={config.bass.strength}
                onChange={(v) => {
                  const strength = Math.round(v)
                  patch('bass', { strength }, () => setBassStrength(strength))
                }}
                onComplete={persist}
              />
            </Module>

            <Module
              styles={styles}
              title={t('setting_audiofx_stereo')}
              enabled={config.virtualizer.enabled}
              onToggle={(v) => toggle('virtualizer', v)}
            >
              <SliderRow
                styles={styles}
                valueText={`${Math.round(config.virtualizer.strength / 10)}%`}
                min={0}
                max={1000}
                step={10}
                value={config.virtualizer.strength}
                onChange={(v) => {
                  const strength = Math.round(v)
                  patch('virtualizer', { strength }, () => setVirtualizerStrength(strength))
                }}
                onComplete={persist}
              />
            </Module>

            <Module
              styles={styles}
              title={t('setting_audiofx_loudness')}
              enabled={config.loudness.enabled}
              onToggle={(v) => toggle('loudness', v)}
            >
              <SliderRow
                styles={styles}
                valueText={`${(config.loudness.gain / 100).toFixed(1)} dB`}
                min={0}
                max={1200}
                step={50}
                value={config.loudness.gain}
                onChange={(v) => {
                  const gain = Math.round(v / 50) * 50
                  patch('loudness', { gain }, () => setLoudnessGain(gain))
                }}
                onComplete={persist}
              />
            </Module>

            <Module
              styles={styles}
              title={t('setting_audiofx_reverb')}
              enabled={config.reverb.enabled}
              onToggle={(v) => toggle('reverb', v)}
            >
              {reverbPresets.names.length > 0 ? (
                <View style={styles.presetWrap}>
                  {reverbPresets.names.map((name, i) => {
                    const val = reverbPresets.values[i]
                    const active = config.reverb.preset === val
                    return (
                      <TouchableOpacity
                        key={val}
                        style={[styles.presetCell, active && styles.presetActive]}
                        onPress={() => {
                          patch('reverb', { preset: val }, () => setReverbPreset(val))
                          persist()
                        }}
                      >
                        <Text style={[styles.presetText, active && styles.presetTextActive]}>
                          {name}
                        </Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>
              ) : (
                <Text style={styles.moduleDesc}>{t('setting_audiofx_no_preset')}</Text>
              )}
            </Module>

            <TouchableOpacity style={styles.resetBtn} onPress={handleReset}>
              <Text style={styles.resetText}>{t('setting_audiofx_reset')}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Section>
  )
})
