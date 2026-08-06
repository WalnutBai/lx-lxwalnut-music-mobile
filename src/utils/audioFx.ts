import { NativeModules } from 'react-native'
import { getData, saveData } from '@/plugins/storage'

const AudioFxModule = (NativeModules as any).AudioFxModule
const TrackPlayerModule = (NativeModules as any).TrackPlayerModule

export interface AudioFxConfig {
  /** 低音（BassBoost）：strength 0~1000 */
  bass: { enabled: boolean; strength: number }
  /** 高音（DynamicsProcessing 的 postEq 单频段）：db 为 millibel（可为负） */
  treble: { enabled: boolean; db: number }
  /** 立体声宽度（Virtualizer）：strength 0~1000 */
  virtualizer: { enabled: boolean; strength: number }
  /** 等响度（LoudnessEnhancer）：gain 为 millibel */
  loudness: { enabled: boolean; gain: number }
  /** 混响（PresetReverb）：preset 为预设索引 */
  reverb: { enabled: boolean; preset: number }
}

const DEFAULT_CONFIG: AudioFxConfig = {
  bass: { enabled: false, strength: 0 },
  treble: { enabled: false, db: 0 },
  virtualizer: { enabled: false, strength: 0 },
  loudness: { enabled: false, gain: 0 },
  reverb: { enabled: false, preset: 0 },
}

const KEY = 'audioFxConfig'
let cache: AudioFxConfig | null = null

export function isSupported(): boolean {
  return !!AudioFxModule
}

export async function loadAudioFxConfig(): Promise<AudioFxConfig> {
  if (cache) return cache
  const cfg = await getData<AudioFxConfig>(KEY)
  cache = cfg && typeof cfg === 'object' ? { ...DEFAULT_CONFIG, ...cfg } : { ...DEFAULT_CONFIG }
  return cache
}

export async function saveAudioFxConfig(cfg: AudioFxConfig): Promise<void> {
  cache = cfg
  await saveData(KEY, cfg)
}

export async function getPlayerSessionId(): Promise<number> {
  try {
    return (await TrackPlayerModule.getAudioSessionId()) || 0
  } catch {
    return 0
  }
}

/** 把音效绑定到指定音频会话 id（播放开始后调用） */
export function setSessionId(id: number): void {
  AudioFxModule?.setSessionId(id)
}

// ===== 低音 =====
export function setBassEnabled(enabled: boolean): void {
  AudioFxModule?.setBassEnabled(enabled)
}
export function setBassStrength(strength: number): void {
  AudioFxModule?.setBassStrength(strength)
}

// ===== 高音 =====
export function setTrebleEnabled(enabled: boolean): void {
  AudioFxModule?.setTrebleEnabled(enabled)
}
export function setTrebleDb(millibel: number): void {
  AudioFxModule?.setTrebleDb(millibel)
}

// ===== 立体声宽度 =====
export function setVirtualizerEnabled(enabled: boolean): void {
  AudioFxModule?.setVirtualizerEnabled(enabled)
}
export function setVirtualizerStrength(strength: number): void {
  AudioFxModule?.setVirtualizerStrength(strength)
}

// ===== 等响度 =====
export function setLoudnessEnabled(enabled: boolean): void {
  AudioFxModule?.setLoudnessEnabled(enabled)
}
export function setLoudnessGain(millibel: number): void {
  AudioFxModule?.setLoudnessGain(millibel)
}

// ===== 混响 =====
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

/**
 * 播放开始（或恢复）时调用：读取播放器当前有效会话并绑定音效，
 * 再下发已保存的各音效配置。未播放（会话=0）时直接跳过，等待下次播放触发。
 */
export async function applySavedAudioFx(): Promise<void> {
  if (!AudioFxModule) {
    console.log('[AudioFx] 自动套用跳过：AudioFxModule 不存在')
    return
  }
  const sid = await getPlayerSessionId()
  if (!sid || sid <= 0) {
    console.log('[AudioFx] 自动套用跳过：无有效音频会话')
    return
  }
  console.log('[AudioFx] 自动套用：绑定播放器会话 id=' + sid)
  setSessionId(sid)

  const cfg = await loadAudioFxConfig()
  const apply = (fn: () => void) => {
    try {
      fn()
    } catch (e) {
      console.log('[AudioFx] 应用失败', e)
    }
  }
  if (cfg.bass.enabled) apply(() => { setBassEnabled(true); setBassStrength(cfg.bass.strength) })
  if (cfg.treble.enabled) apply(() => { setTrebleEnabled(true); setTrebleDb(cfg.treble.db) })
  if (cfg.virtualizer.enabled) apply(() => { setVirtualizerEnabled(true); setVirtualizerStrength(cfg.virtualizer.strength) })
  if (cfg.loudness.enabled) apply(() => { setLoudnessEnabled(true); setLoudnessGain(cfg.loudness.gain) })
  if (cfg.reverb.enabled) apply(() => { setReverbEnabled(true); setReverbPreset(cfg.reverb.preset) })
  console.log('[AudioFx] 已应用已保存配置 | bass=' + JSON.stringify(cfg.bass)
    + ' treble=' + JSON.stringify(cfg.treble)
    + ' virtualizer=' + JSON.stringify(cfg.virtualizer)
    + ' loudness=' + JSON.stringify(cfg.loudness)
    + ' reverb=' + JSON.stringify(cfg.reverb))
}
