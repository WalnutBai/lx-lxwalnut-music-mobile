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

// SliderRow / Module 必须定义在组件外（模块作用域）：若定义在组件函数体内，
// 每次父组件重渲染都会生成新的组件类型，React 会把它判为"不同组件"而反复卸载/重建内部 Slider，
// 拖动时原生滑块被频繁重建，导致滑块位置跳变、渲染错乱。提升到模块作用域后类型身份稳定，不再重建。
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
    /** 松手时才落盘（拖动过程中不写存储），与均衡器一致 */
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

  // 拖动时要以「最新配置」为基准做增量修改，但 setState 是异步的，闭包里拿到的 config 会滞后一帧，
  // 于是用 ref 镜像一份最新值。这与均衡器 handleBandChange 用函数式 setLevels(prev => ...) 取最新值同理。
  const cfgRef = useRef<AudioFxConfig>(config)
  const setCfg = useCallback((next: AudioFxConfig) => {
    cfgRef.current = next
    setConfig(next)
  }, [])
  /** 落盘（仅在松手 / 切开关 / 选混响预设 / 恢复默认时调用，绝不在拖动过程中调用） */
  const persist = useCallback(() => {
    void saveAudioFxConfig(cfgRef.current)
  }, [])

  // 把配置整体下发到原生（仅初始化与恢复默认时调用；拖动路径绝不走这里）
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
      logError(`fx_apply_failed stage=native_push reason=${e instanceof Error ? e.message : String(e ?? 'unknown')}`)
    }
  }, [])

  /**
   * 滑块拖动中的轻量更新路径 —— 完全对齐均衡器 handleBandChange 的做法：
   * 只做两件事「更新本地状态」+「一次目标原生调用」。
   *
   * ⚠️ 绝不能在这里写存储、打日志、或重新下发整份配置：
   * 旧实现每个滑动帧都会执行「5 个 setXEnabled + 存储写盘 + 5 组 JSON.stringify 日志」，
   * 而原生每个 setXEnabled 又会 ensureEffects() → applyAllStates() 重跑全部 5 个音效，
   * 单帧放大成数十次跨桥调用与上百行 logcat，滑块渲染滞后 3~10 秒；
   * 滞后期间原生滑块处于 isSliding 状态会忽略受控 value，松手后迟到的旧 value 才落下来，
   * 于是滑块被拉回旧位置 —— 这正是「拉到最高会一帧一帧往上跳」「回不到初始位置」的原因。
   */
  const patch = useCallback(
    <K extends keyof AudioFxConfig>(
      key: K,
      value: Partial<AudioFxConfig[K]>,
      native?: () => void
    ) => {
      setCfg({ ...cfgRef.current, [key]: { ...cfgRef.current[key], ...value } })
      try {
        native?.()
      } catch {
        // 原生模块缺失（未打包）时静默忽略，界面照常可调、配置照常保存
      }
    },
    [setCfg]
  )

  /** 开关切换：只动这一个音效，不再连带重跑其余 4 个 */
  const toggle = useCallback(
    (key: keyof AudioFxConfig, enabled: boolean) => {
      patch(key, { enabled } as any, () => {
        const cur = cfgRef.current
        switch (key) {
          case 'bass':
            setBassEnabled(enabled)
            if (enabled) setBassStrength(cur.bass.strength)
            break
          case 'virtualizer':
            setVirtualizerEnabled(enabled)
            if (enabled) setVirtualizerStrength(cur.virtualizer.strength)
            break
          case 'loudness':
            setLoudnessEnabled(enabled)
            if (enabled) setLoudnessGain(cur.loudness.gain)
            break
          case 'reverb':
            setReverbEnabled(enabled)
            if (enabled) setReverbPreset(cur.reverb.preset)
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
      // 原生音效模块已编译进安装包时，绑定当前会话并下发已保存配置（预览用）；
      // 未打包（原生模块缺失）时跳过，但控件照常渲染，配置可保存，打包后自动生效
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
