import { useCallback, useEffect, useRef, useState } from 'react'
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

type Status = 'loading' | 'ready' | 'error' | 'unsupported'

export const DEFAULT_CONFIG: AudioFxConfig = {
  bass: { enabled: false, strength: 0 },
  virtualizer: { enabled: false, strength: 0 },
  loudness: { enabled: false, gain: 0 },
  reverb: { enabled: false, preset: 0 },
}

export default function useAudioFx() {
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

  return {
    status,
    config,
    reverbPresets,
    supported,
    patch,
    toggle,
    persist,
    handleReset,
    retry: init,
  }
}
