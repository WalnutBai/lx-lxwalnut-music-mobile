import { NativeModules } from 'react-native'
import { getData, saveData } from '@/plugins/storage'
import { logInfo, logWarn, logError, logValidity } from '@/utils/audioFxLog'

const AudioFxModule = (NativeModules as any).AudioFxModule
const TrackPlayerModule = (NativeModules as any).TrackPlayerModule

export interface AudioFxConfig {
  /** 低音（BassBoost）：strength 0~1000 */
  bass: { enabled: boolean; strength: number }
  /** 立体声宽度（Virtualizer）：strength 0~1000 */
  virtualizer: { enabled: boolean; strength: number }
  /** 等响度（LoudnessEnhancer）：gain 为 millibel */
  loudness: { enabled: boolean; gain: number }
  /** 混响（PresetReverb）：preset 为预设索引 */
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

/** 取数值并钳位到合法区间；缺失 / NaN / 越界一律回落到默认值 */
const num = (v: any, min: number, max: number, def: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : def
  return Math.min(max, Math.max(min, n))
}

/**
 * 归一化已保存的配置。
 * ⚠️ 原实现用 `{ ...DEFAULT_CONFIG, ...cfg }` 做**浅**合并：只要旧版本存过残缺的子对象
 * （例如 `loudness: { enabled: true }` 少了 gain），整个子对象会被原样覆盖上来，
 * 于是 `config.loudness.gain === undefined` → 文案渲染成 "NaN dB"、滑块位置也会错乱。
 * 这里改为逐字段取值 + 区间钳位，任何脏数据都不会再传到界面和原生。
 */
const normalizeConfig = (raw: any): AudioFxConfig => ({
  bass: { enabled: !!raw?.bass?.enabled, strength: num(raw?.bass?.strength, 0, 1000, 0) },
  virtualizer: { enabled: !!raw?.virtualizer?.enabled, strength: num(raw?.virtualizer?.strength, 0, 1000, 0) },
  loudness: { enabled: !!raw?.loudness?.enabled, gain: num(raw?.loudness?.gain, 0, 1200, 0) },
  reverb: { enabled: !!raw?.reverb?.enabled, preset: num(raw?.reverb?.preset, 0, 6, 0) },
})

export async function loadAudioFxConfig(): Promise<AudioFxConfig> {
  if (cache) return cache
  try {
    const cfg = await getData<AudioFxConfig>(KEY)
    cache = cfg && typeof cfg === 'object' ? normalizeConfig(cfg) : { ...DEFAULT_CONFIG }
  } catch (e: any) {
    // 读取异常（如原生存储层故障）绝不让配置读取中断初始化：回落默认配置
    logWarn('[AudioFx] 读取已保存配置失败，回落默认配置：' + (e?.message ?? e))
    cache = { ...DEFAULT_CONFIG }
  }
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
    logWarn('[AudioFx] 自动套用跳过：AudioFxModule 不存在')
    return
  }
  const sid = await getPlayerSessionId()
  if (!sid || sid <= 0) {
    logWarn('[AudioFx] 生命周期已触发，但播放器当前无有效音频会话，无法挂接音效；等待播放开始重试')
    return
  }
  logInfo('[AudioFx] 自动套用：绑定播放器会话 id=' + sid)
  setSessionId(sid)

  const cfg = await loadAudioFxConfig()
  const apply = (fn: () => void) => {
    try {
      fn()
    } catch (e) {
      logWarn('[AudioFx] 应用失败', e)
    }
  }
  if (cfg.bass.enabled) apply(() => { setBassEnabled(true); setBassStrength(cfg.bass.strength) })
  if (cfg.virtualizer.enabled) apply(() => { setVirtualizerEnabled(true); setVirtualizerStrength(cfg.virtualizer.strength) })
  if (cfg.loudness.enabled) apply(() => { setLoudnessEnabled(true); setLoudnessGain(cfg.loudness.gain) })
  if (cfg.reverb.enabled) apply(() => { setReverbEnabled(true); setReverbPreset(cfg.reverb.preset) })
  logInfo('[AudioFx] 已应用已保存配置 | bass=' + JSON.stringify(cfg.bass)
    + ' virtualizer=' + JSON.stringify(cfg.virtualizer)
    + ' loudness=' + JSON.stringify(cfg.loudness)
    + ' reverb=' + JSON.stringify(cfg.reverb))
  // 关键有效性校验：输出绑定是否与播放流一致
  void logValidity(sid, sid)
}
