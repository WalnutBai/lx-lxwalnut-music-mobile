import { NativeModules } from 'react-native'
import { getData, saveData } from '@/plugins/storage'
import { logError } from '@/utils/audioFxLog'

const AudioFxModule = (NativeModules as any).AudioFxModule
const TrackPlayerModule = (NativeModules as any).TrackPlayerModule

export interface AudioFxConfig {
  bass: { enabled: boolean; strength: number }
  virtualizer: { enabled: boolean; strength: number }
  loudness: { enabled: boolean; gain: number }
  reverb: { enabled: boolean; preset: number }
}

const DEFAULT_CONFIG: AudioFxConfig = {
  bass: { enabled: false, strength: 0 },
  virtualizer: { enabled: false, strength: 0 },
  loudness: { enabled: false, gain: 0 },
  reverb: { enabled: false, preset: 0 },
}

const KEY = 'audioFxConfig'
let cache: AudioFxConfig | null = null

export function isSupported(): boolean {
  return !!AudioFxModule
}

const num = (v: any, min: number, max: number, def: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : def
  return Math.min(max, Math.max(min, n))
}

const normalizeConfig = (raw: any): AudioFxConfig => ({
  bass: { enabled: !!raw?.bass?.enabled, strength: num(raw?.bass?.strength, 0, 1000, 0) },
  virtualizer: {
    enabled: !!raw?.virtualizer?.enabled,
    strength: num(raw?.virtualizer?.strength, 0, 1000, 0),
  },
  loudness: { enabled: !!raw?.loudness?.enabled, gain: num(raw?.loudness?.gain, 0, 1200, 0) },
  reverb: { enabled: !!raw?.reverb?.enabled, preset: num(raw?.reverb?.preset, 0, 6, 0) },
})

export async function loadAudioFxConfig(): Promise<AudioFxConfig> {
  if (cache) return cache
  try {
    const cfg = await getData<AudioFxConfig>(KEY)
    cache = cfg && typeof cfg === 'object' ? normalizeConfig(cfg) : { ...DEFAULT_CONFIG }
  } catch (e: any) {
    logError(
      `fx_config_load_failed stage=config_load reason=${e?.message ?? 'unknown'} action=use_default`
    )
    cache = { ...DEFAULT_CONFIG }
  }
  return cache
}

export async function saveAudioFxConfig(cfg: AudioFxConfig): Promise<void> {
  cache = cfg
  await saveData(KEY, cfg)
}

export const resetAudioFxConfigCache = () => {
  cache = null
}

export async function getPlayerSessionId(): Promise<number> {
  try {
    return (await TrackPlayerModule.getAudioSessionId()) || 0
  } catch {
    return 0
  }
}

export function setSessionId(id: number): void {
  AudioFxModule?.setSessionId(id)
}

export function setBassEnabled(enabled: boolean): void {
  AudioFxModule?.setBassEnabled(enabled)
}
export function setBassStrength(strength: number): void {
  AudioFxModule?.setBassStrength(strength)
}

export function setVirtualizerEnabled(enabled: boolean): void {
  AudioFxModule?.setVirtualizerEnabled(enabled)
}
export function setVirtualizerStrength(strength: number): void {
  AudioFxModule?.setVirtualizerStrength(strength)
}

export function setLoudnessEnabled(enabled: boolean): void {
  AudioFxModule?.setLoudnessEnabled(enabled)
}
export function setLoudnessGain(millibel: number): void {
  AudioFxModule?.setLoudnessGain(millibel)
}

export function setReverbEnabled(enabled: boolean): void {
  AudioFxModule?.setReverbEnabled(enabled)
}
export function setReverbPreset(preset: number): void {
  AudioFxModule?.setReverbPreset(preset)
}
export async function getReverbPresets(): Promise<{ names: string[]; values: number[] }> {
  try {
    const res = await AudioFxModule.getReverbPresets()
    return { names: (res && res.names) ?? [], values: (res && res.values) ?? [] }
  } catch {
    return { names: [], values: [] }
  }
}

export async function applySavedAudioFx(): Promise<void> {
  if (!AudioFxModule) return
  const sid = await getPlayerSessionId()
  if (!sid || sid <= 0) return
  setSessionId(sid)

  const cfg = await loadAudioFxConfig()
  const apply = (fn: () => void) => {
    try {
      fn()
    } catch (e: unknown) {
      logError(
        `fx_apply_failed stage=apply reason=${e instanceof Error ? e.message : String(e ?? 'unknown')}`
      )
    }
  }
  if (cfg.bass.enabled)
    apply(() => {
      setBassEnabled(true)
      setBassStrength(cfg.bass.strength)
    })
  if (cfg.virtualizer.enabled)
    apply(() => {
      setVirtualizerEnabled(true)
      setVirtualizerStrength(cfg.virtualizer.strength)
    })
  if (cfg.loudness.enabled)
    apply(() => {
      setLoudnessEnabled(true)
      setLoudnessGain(cfg.loudness.gain)
    })
  if (cfg.reverb.enabled)
    apply(() => {
      setReverbEnabled(true)
      setReverbPreset(cfg.reverb.preset)
    })
}
