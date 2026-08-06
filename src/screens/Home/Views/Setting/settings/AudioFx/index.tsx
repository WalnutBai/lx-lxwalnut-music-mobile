import { memo, useCallback, useEffect, useState, type ReactNode } from 'react'
import { View, Text as RNText, Switch, TouchableOpacity } from 'react-native'

import Section from '../../components/Section'
import Slider from '@/components/common/Slider'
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
  setTrebleEnabled,
  setTrebleDb,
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

const DEFAULT_CONFIG: AudioFxConfig = {
  bass: { enabled: false, strength: 0 },
  treble: { enabled: false, db: 0 },
  virtualizer: { enabled: false, strength: 0 },
  loudness: { enabled: false, gain: 0 },
  reverb: { enabled: false, preset: 0 },
}

type Status = 'loading' | 'ready' | 'error' | 'unsupported'

// SliderRow / Module 必须定义在组件外（模块作用域）：若定义在组件函数体内，
// 每次父组件重渲染都会生成新的组件类型，React 会把它判为"不同组件"而反复卸载/重建内部 Slider，
// 拖动时原生滑块被频繁重建，导致滑块位置跳变、渲染错乱。提升到模块作用域后类型身份稳定，不再重建。
type AudioFxStyles = Record<string, any>

const SliderRow = ({ styles, valueText, min, max, step, value, onChange }: {
  styles: AudioFxStyles
  valueText: string
  min: number
  max: number
  step: number
  value: number
  onChange: (v: number) => void
}) => (
  <View style={styles.sliderRow}>
    <Slider minimumValue={min} maximumValue={max} step={step} value={value} onValueChange={onChange} />
    <RNText style={styles.sliderVal}>{valueText}</RNText>
  </View>
)

const Module = ({ styles, title, desc, enabled, onToggle, children }: {
  styles: AudioFxStyles
  title: string
  desc?: string
  enabled: boolean
  onToggle: (v: boolean) => void
  children?: ReactNode
}) => (
  <View style={styles.module}>
    <View style={styles.moduleHeader}>
      <RNText style={styles.moduleTitle}>{title}</RNText>
      <Switch value={enabled} onValueChange={onToggle} thumbColor={enabled ? '#fff' : '#f4f3f4'} />
    </View>
    {desc ? <RNText style={styles.moduleDesc}>{desc}</RNText> : null}
    {enabled && children ? <View style={styles.moduleBody}>{children}</View> : null}
  </View>
)

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()

  const [status, setStatus] = useState<Status>('loading')
  const [config, setConfig] = useState<AudioFxConfig>({ ...DEFAULT_CONFIG })
  const [reverbPresets, setReverbPresets] = useState<{ names: string[]; values: number[] }>({ names: [], values: [] })

  // 把配置整体下发到原生（预览/保存时调用）
  const applyConfigToNative = useCallback((cfg: AudioFxConfig) => {
    try {
      console.log('[AudioFx] 下发配置到原生 | bass=' + JSON.stringify(cfg.bass)
        + ' treble=' + JSON.stringify(cfg.treble)
        + ' virtualizer=' + JSON.stringify(cfg.virtualizer)
        + ' loudness=' + JSON.stringify(cfg.loudness)
      + ' reverb=' + JSON.stringify(cfg.reverb))
      setBassEnabled(cfg.bass.enabled); if (cfg.bass.enabled) setBassStrength(cfg.bass.strength)
      setTrebleEnabled(cfg.treble.enabled); if (cfg.treble.enabled) setTrebleDb(cfg.treble.db)
      setVirtualizerEnabled(cfg.virtualizer.enabled); if (cfg.virtualizer.enabled) setVirtualizerStrength(cfg.virtualizer.strength)
      setLoudnessEnabled(cfg.loudness.enabled); if (cfg.loudness.enabled) setLoudnessGain(cfg.loudness.gain)
      setReverbEnabled(cfg.reverb.enabled); if (cfg.reverb.enabled) setReverbPreset(cfg.reverb.preset)
    } catch (e) {
      console.log('[AudioFx] 下发失败', e)
    }
  }, [])

  const update = useCallback((next: AudioFxConfig) => {
    setConfig(next)
    void saveAudioFxConfig(next)
    applyConfigToNative(next)
  }, [applyConfigToNative])

  const supported = isSupported()

  const init = useCallback(async () => {
    setStatus('loading')
    try {
      const cfg = await loadAudioFxConfig()
      const presets = await getReverbPresets()
      setConfig(cfg)
      setReverbPresets(presets)
      setStatus('ready')
      // 原生音效模块已编译进安装包时，绑定当前会话并下发已保存配置（预览用）；
      // 未打包（原生模块缺失）时跳过，但控件照常渲染，配置可保存，打包后自动生效
      if (isSupported()) {
        const sid = await getPlayerSessionId()
        if (sid > 0) setSessionId(sid)
        applyConfigToNative(cfg)
      }
      console.log('[AudioFx] init 完成，supported=' + isSupported())
    } catch (e: any) {
      console.log('[AudioFx] init 失败', e)
      setStatus('ready')
    }
  }, [applyConfigToNative])

  // 进入即绑定会话；播放/恢复时切到播放器会话并套用配置。
  // 注意：非播放状态（Stopped/None）不再清零会话——否则会触发原生 releaseSessionEffects()
  // 把正在生效的音效实例销毁，导致切歌/停止后音效消失。保留当前绑定会话即可（暂停后音频会话仍存在）。
  useEffect(() => {
    void init()
    const unsub = onStateChange((state) => {
      if (state === 'Playing' || state === 'Paused') {
        void applySavedAudioFx()
      }
    })
    return () => { unsub() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [init])

  const handleReset = useCallback(() => {
    update({ ...DEFAULT_CONFIG })
    console.log('[AudioFx] 已恢复默认')
  }, [update])

  const styles = createStyle({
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
      backgroundColor: theme['c-primary-alpha-500'],
      alignItems: 'center',
      justifyContent: 'center',
    },
    presetActive: {
      backgroundColor: theme['c-primary'],
    },
    presetText: {
      fontSize: 12,
      color: theme['c-font-label'],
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
      backgroundColor: theme['c-primary-alpha-500'],
    },
    resetText: {
      color: theme['c-font'],
      fontSize: 13,
    },
  })

  return (
    <Section title={t('setting_audiofx')} sectionId="setting_audiofx">
      <View>
        {!supported && (
          <RNText style={styles.banner}>{t('setting_audiofx_need_package')}</RNText>
        )}
        {status === 'loading' && (
          <RNText style={styles.hint}>{t('setting_audiofx_loading')}</RNText>
        )}

        {status !== 'loading' && (
          <View>
            <Module styles={styles}
              title={t('setting_audiofx_bass')}
              enabled={config.bass.enabled}
              onToggle={(v) => update({ ...config, bass: { ...config.bass, enabled: v } })}
            >
              <SliderRow styles={styles}
                valueText={`${Math.round(config.bass.strength / 10)}%`}
                min={0}
                max={1000}
                step={10}
                value={config.bass.strength}
                onChange={(v) => update({ ...config, bass: { ...config.bass, strength: Math.round(v) } })}
              />
            </Module>

            <Module styles={styles}
              title={t('setting_audiofx_treble')}
              enabled={config.treble.enabled}
              onToggle={(v) => update({ ...config, treble: { ...config.treble, enabled: v } })}
            >
              <SliderRow styles={styles}
                valueText={`${(config.treble.db / 100).toFixed(1)} dB`}
                min={-1200}
                max={1200}
                step={50}
                value={config.treble.db}
                onChange={(v) => update({ ...config, treble: { ...config.treble, db: Math.round(v / 50) * 50 } })}
              />
            </Module>

            <Module styles={styles}
              title={t('setting_audiofx_stereo')}
              enabled={config.virtualizer.enabled}
              onToggle={(v) => update({ ...config, virtualizer: { ...config.virtualizer, enabled: v } })}
            >
              <SliderRow styles={styles}
                valueText={`${Math.round(config.virtualizer.strength / 10)}%`}
                min={0}
                max={1000}
                step={10}
                value={config.virtualizer.strength}
                onChange={(v) => update({ ...config, virtualizer: { ...config.virtualizer, strength: Math.round(v) } })}
              />
            </Module>

            <Module styles={styles}
              title={t('setting_audiofx_loudness')}
              enabled={config.loudness.enabled}
              onToggle={(v) => update({ ...config, loudness: { ...config.loudness, enabled: v } })}
            >
              <SliderRow styles={styles}
                valueText={`${(config.loudness.gain / 100).toFixed(1)} dB`}
                min={0}
                max={1200}
                step={50}
                value={config.loudness.gain}
                onChange={(v) => update({ ...config, loudness: { ...config.loudness, gain: Math.round(v / 50) * 50 } })}
              />
            </Module>

            <Module styles={styles}
              title={t('setting_audiofx_reverb')}
              enabled={config.reverb.enabled}
              onToggle={(v) => update({ ...config, reverb: { ...config.reverb, enabled: v } })}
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
                        onPress={() => update({ ...config, reverb: { ...config.reverb, preset: val } })}
                      >
                        <RNText style={[styles.presetText, active && styles.presetTextActive]}>{name}</RNText>
                      </TouchableOpacity>
                    )
                  })}
                </View>
              ) : (
                <RNText style={styles.moduleDesc}>{t('setting_audiofx_no_preset')}</RNText>
              )}
            </Module>

            <TouchableOpacity style={styles.resetBtn} onPress={handleReset}>
              <RNText style={styles.resetText}>{t('setting_audiofx_reset')}</RNText>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Section>
  )
})
