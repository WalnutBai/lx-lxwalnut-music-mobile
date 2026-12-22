import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '@/utils/log'
import {
  DEFAULT_KEYWORDS,
  DEFAULT_SETTINGS,
  ID_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  STORAGE_KEY,
} from './constants'
import type { SourceKeywords, TestSettings } from './types'

const EMPTY_IDS: SourceKeywords = { kw: '', kg: '', tx: '', wy: '', mg: '', qs: '' }

export const loadSavedKeywords = async (): Promise<SourceKeywords> => {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY)
    if (saved) {
      const merged = { ...DEFAULT_KEYWORDS, ...JSON.parse(saved) } as SourceKeywords
      if (merged.qs === '晴天') merged.qs = DEFAULT_KEYWORDS.qs
      return merged
    }
  } catch {}
  return { ...DEFAULT_KEYWORDS }
}

export const saveKeywords = async (keywords: SourceKeywords) => {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(keywords))
  } catch (error) {
    log.error(
      `APP keyword_save_failed stage=storage reason=${error instanceof Error ? error.message : String(error)}`
    )
  }
}

export const loadSavedIds = async (): Promise<SourceKeywords> => {
  try {
    const saved = await AsyncStorage.getItem(ID_STORAGE_KEY)
    if (saved) return { ...EMPTY_IDS, ...JSON.parse(saved) }
  } catch {}
  return { ...EMPTY_IDS }
}

export const saveIds = async (ids: SourceKeywords) => {
  try {
    await AsyncStorage.setItem(ID_STORAGE_KEY, JSON.stringify(ids))
  } catch (error) {
    log.error(
      `APP id_save_failed stage=storage reason=${error instanceof Error ? error.message : String(error)}`
    )
  }
}

export const loadSavedSettings = async (): Promise<TestSettings> => {
  try {
    const saved = await AsyncStorage.getItem(SETTINGS_STORAGE_KEY)
    if (saved) return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) }
  } catch {}
  return { ...DEFAULT_SETTINGS }
}

export const saveSettings = async (settings: TestSettings) => {
  try {
    await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch (error) {
    log.error(
      `APP settings_save_failed stage=storage reason=${error instanceof Error ? error.message : String(error)}`
    )
  }
}
