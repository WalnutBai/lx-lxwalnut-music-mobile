import { NativeModules } from 'react-native'
import { getData, saveData } from '@/plugins/storage'
import { logError } from '@/utils/audioFxLog'

const EqualizerModule = (NativeModules as any).EqualizerModule
const TrackPlayerModule = (NativeModules as any).TrackPlayerModule

interface EqConfig {
  enabled: boolean
  preset: number
  levels: number[]
  customId?: string
}

export interface CustomPreset {
  id: string
  name: string
  levels: number[]
  bands: number
}

const EQ_CONFIG_KEY = 'equalizerConfig'

let cache: EqConfig | null = null
const configListeners = new Set<() => void>()

const notifyConfig = () => {
  for (const listener of configListeners) listener()
}

export const subscribeEqConfig = (listener: () => void) => {
  configListeners.add(listener)
  return () => {
    configListeners.delete(listener)
  }
}

export const getEqEnabled = (): boolean => cache?.enabled === true

export function isSupported(): boolean {
  return !!EqualizerModule
}

export async function loadEqConfig(): Promise<EqConfig | null> {
  if (cache) return cache
  const cfg = await getData<EqConfig>(EQ_CONFIG_KEY)
  cache = cfg
  notifyConfig()
  return cfg
}

export async function saveEqConfig(cfg: EqConfig): Promise<void> {
  cache = cfg
  notifyConfig()
  await saveData(EQ_CONFIG_KEY, cfg)
}

export const resetEqConfigCache = () => {
  cache = null
}

const CUSTOM_PRESETS_KEY = 'equalizerCustomPresets'

export async function loadCustomPresets(): Promise<CustomPreset[]> {
  const list = await getData<CustomPreset[]>(CUSTOM_PRESETS_KEY)
  return Array.isArray(list) ? list : []
}

export async function saveCustomPreset(
  name: string,
  levels: number[],
  bands: number
): Promise<CustomPreset> {
  const list = await loadCustomPresets()
  const cp: CustomPreset = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    levels: [...levels],
    bands,
  }
  list.push(cp)
  await saveData(CUSTOM_PRESETS_KEY, list)
  return cp
}

export async function deleteCustomPreset(id: string): Promise<void> {
  const list = await loadCustomPresets()
  await saveData(
    CUSTOM_PRESETS_KEY,
    list.filter((c) => c.id !== id)
  )
}

export async function getPlayerSessionId(): Promise<number> {
  try {
    return (await TrackPlayerModule.getAudioSessionId()) || 0
  } catch {
    return 0
  }
}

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

async function getBandLevel(band: number): Promise<number> {
  return await EqualizerModule.getBandLevel(band)
}

export function setBandLevel(band: number, level: number): void {
  EqualizerModule?.setBandLevel(band, level)
}

export async function getNumberOfPresets(): Promise<number> {
  return await EqualizerModule.getNumberOfPresets()
}

async function getPresetName(preset: number): Promise<string> {
  return await EqualizerModule.getPresetName(preset)
}

export function usePreset(preset: number): void {
  EqualizerModule?.usePreset(preset)
}

interface PresetLevelsResult {
  applied: boolean
  levels: number[]
}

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

export async function applySavedEq(): Promise<void> {
  if (!EqualizerModule) {
    return
  }
  const sid = await getPlayerSessionId()
  if (!sid || sid <= 0) {
    return
  }
  setSessionId(sid)

  const cfg = await loadEqConfig()
  if (!cfg) {
    return
  }
  if (!cfg.enabled) {
    return
  }
  try {
    const bands = await EqualizerModule.getNumberOfBands()
    EqualizerModule.setEnabled(true)
    if (cfg.preset >= 0) {
      try {
        EqualizerModule.usePreset(cfg.preset)
      } catch (e) {
        logError(
          `eq_apply_failed stage=use_preset preset=${cfg.preset} reason=${e instanceof Error ? e.message : String(e ?? 'unknown')} action=use_saved_levels`
        )
      }
    }
    const levels = cfg.levels ?? []
    const n = Math.min(levels.length, bands)
    for (let i = 0; i < n; i++) {
      try {
        EqualizerModule.setBandLevel(i, levels[i])
      } catch (e) {
        logError(
          `eq_apply_failed stage=set_band_level id=${i} reason=${e instanceof Error ? e.message : String(e ?? 'unknown')}`
        )
      }
    }
  } catch (e) {
    logError(
      `eq_apply_failed stage=instance_init reason=${e instanceof Error ? e.message : String(e ?? 'unknown')}`
    )
  }
}
