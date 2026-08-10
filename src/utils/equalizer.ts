import { NativeModules } from 'react-native'
import { getData, saveData } from '@/plugins/storage'
import { logInfo, logWarn, logError, logValidity } from '@/utils/audioFxLog'

const EqualizerModule = (NativeModules as any).EqualizerModule
const TrackPlayerModule = (NativeModules as any).TrackPlayerModule

export interface EqConfig {
  enabled: boolean
  /** 系统预设索引；-1 表示自定义（手动调过频段或选定了命名预设） */
  preset: number
  /** 每个频段的增益，单位 millibel（与系统 Equalizer 一致） */
  levels: number[]
  /** 当选择的是命名自定义预设时，记录其 id；否则为空 */
  customId?: string
}

/** 命名自定义预设 */
export interface CustomPreset {
  id: string
  name: string
  levels: number[]
  /** 保存时的设备频段数，应用到不同段数设备时做插值 */
  bands: number
}

const EQ_CONFIG_KEY = 'equalizerConfig'

let cache: EqConfig | null = null

export function isSupported(): boolean {
  return !!EqualizerModule
}

export async function loadEqConfig(): Promise<EqConfig | null> {
  if (cache) return cache
  const cfg = await getData<EqConfig>(EQ_CONFIG_KEY)
  cache = cfg
  return cfg
}

export async function saveEqConfig(cfg: EqConfig): Promise<void> {
  cache = cfg
  await saveData(EQ_CONFIG_KEY, cfg)
}

const CUSTOM_PRESETS_KEY = 'equalizerCustomPresets'

export async function loadCustomPresets(): Promise<CustomPreset[]> {
  const list = await getData<CustomPreset[]>(CUSTOM_PRESETS_KEY)
  return Array.isArray(list) ? list : []
}

export async function saveCustomPreset(name: string, levels: number[], bands: number): Promise<CustomPreset> {
  const list = await loadCustomPresets()
  const cp: CustomPreset = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    levels: [...levels],
    bands,
  }
  list.push(cp)
  await saveData(CUSTOM_PRESETS_KEY, list)
  logInfo('[EQ] 保存自定义预设 name=' + name + ' id=' + cp.id + ' bands=' + bands)
  return cp
}

export async function deleteCustomPreset(id: string): Promise<void> {
  const list = await loadCustomPresets()
  await saveData(CUSTOM_PRESETS_KEY, list.filter(c => c.id !== id))
  logInfo('[EQ] 删除自定义预设 id=' + id)
}

/**
 * 返回播放器当前使用的音频会话 id；未播放时为 0。
 * 均衡器只能绑定到 >0 的有效会话。
 */
export async function getPlayerSessionId(): Promise<number> {
  try {
    return (await TrackPlayerModule.getAudioSessionId()) || 0
  } catch {
    return 0
  }
}

/** 把均衡器绑定到指定音频会话 id（播放开始后调用） */
export function setSessionId(id: number): void {
  EqualizerModule?.setSessionId(id)
}

export async function getNumberOfBands(): Promise<number> {
  return await EqualizerModule.getNumberOfBands()
}

export async function getBandLevelRange(): Promise<[number, number]> {
  const arr = await EqualizerModule.getBandLevelRange()
  return [arr[0], arr[1]]
}

export async function getCenterFreq(band: number): Promise<number> {
  return await EqualizerModule.getCenterFreq(band)
}

export async function getBandLevel(band: number): Promise<number> {
  return await EqualizerModule.getBandLevel(band)
}

export function setBandLevel(band: number, level: number): void {
  EqualizerModule?.setBandLevel(band, level)
}

export async function getNumberOfPresets(): Promise<number> {
  return await EqualizerModule.getNumberOfPresets()
}

export async function getPresetName(preset: number): Promise<string> {
  return await EqualizerModule.getPresetName(preset)
}

export function usePreset(preset: number): void {
  EqualizerModule?.usePreset(preset)
}

/**
 * 原子应用预设并读回所有频段增益（原生侧同步完成，避免中途实例被释放导致读回失败）。
 * 返回 millibel 数组，顺序与各频段一致。
 */
export interface PresetLevelsResult {
  applied: boolean
  levels: number[]
}

/**
 * 原子应用预设并读回所有频段增益。
 * applied=true 表示原生 usePreset 真实生效（通常在播放器会话上）；
 * applied=false 表示设备/保活会话限制导致预设无法应用，JS 侧应回退到内置标准曲线。
 */
export async function getPresetLevels(preset: number): Promise<PresetLevelsResult> {
  try {
    const res = await EqualizerModule.getPresetLevels(preset)
    const applied = !!(res && res.applied)
    const levels = res && Array.isArray(res.levels) ? (res.levels as number[]) : []
    return { applied, levels }
  } catch {
    return { applied: false, levels: [] }
  }
}

export function setEnabled(enabled: boolean): void {
  EqualizerModule?.setEnabled(enabled)
}

/**
 * 播放开始（或恢复）时调用：读取播放器当前有效会话并绑定均衡器，
 * 再下发已保存的均衡器配置。未播放（会话=0）时直接跳过，等待下次播放触发。
 */
export async function applySavedEq(): Promise<void> {
  if (!EqualizerModule) {
    logWarn('[EQ] 自动套用跳过：EqualizerModule 不存在')
    return
  }
  const sid = await getPlayerSessionId()
  if (!sid || sid <= 0) {
    logWarn('[EQ] 生命周期已触发，但播放器当前无有效音频会话（未播放），无法挂接 EQ；等待播放开始重试')
    return
  }
  logInfo('[EQ] 自动套用：绑定播放器会话 id=' + sid)
  setSessionId(sid)

  const cfg = await loadEqConfig()
  if (!cfg) {
    logWarn('[EQ] 自动套用跳过原因：无已保存的 EQ 配置')
    return
  }
  if (!cfg.enabled) {
    logWarn('[EQ] 自动套用跳过原因：均衡器开关为关闭（enabled=false），仅挂接不调节')
    return
  }
  logInfo('[EQ] 自动套用开始：preset=' + cfg.preset + ' enabled=' + cfg.enabled + ' levels=' + JSON.stringify(cfg.levels))
  try {
    const bands = await EqualizerModule.getNumberOfBands()
    EqualizerModule.setEnabled(true)
    if (cfg.preset >= 0) {
      try {
        EqualizerModule.usePreset(cfg.preset)
        logInfo('[EQ] 自动套用：已应用预设 preset=' + cfg.preset)
      } catch (e) {
        logWarn('[EQ] 自动套用：usePreset 失败（设备预设集不同或 disabled），改用手动 levels', e)
      }
    } else {
      logInfo('[EQ] 自动套用：无预设（preset<0），直接套用自定义 levels')
    }
    const levels = cfg.levels ?? []
    const n = Math.min(levels.length, bands)
    for (let i = 0; i < n; i++) {
      try {
        EqualizerModule.setBandLevel(i, levels[i])
      } catch (e) {
        logWarn('[EQ] 自动套用：setBandLevel(' + i + ') 失败:', e)
      }
    }
    logInfo('[EQ] 自动套用完成：增益已下发, bands=' + bands)
  } catch (e) {
    logError('[EQ] 自动套用失败（音频会话可能尚未激活），实例创建失败:', e)
  }
  // 关键有效性校验：无论是否创建成功都输出结论，便于区分「代码未执行/执行但无效/生效」
  void logValidity(sid, sid)
}
