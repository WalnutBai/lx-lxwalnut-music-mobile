import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '@/utils/log'
import { DEFAULT_KEYWORDS, DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, STORAGE_KEY } from './constants'
import type { SourceKeywords, TestSettings } from './types'

export const loadSavedKeywords = async (): Promise<SourceKeywords> => {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY)
    if (saved) return JSON.parse(saved)
  } catch {}
  return { ...DEFAULT_KEYWORDS }
}

export const saveKeywords = async (keywords: SourceKeywords) => {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(keywords))
  } catch (error) {
    log.error('[源测试] 保存关键词失败:', error)
  }
}

export const loadSavedSettings = async (): Promise<TestSettings> => {
  try {
    const saved = await AsyncStorage.getItem(SETTINGS_STORAGE_KEY)
    if (saved) return JSON.parse(saved)
  } catch {}
  return { ...DEFAULT_SETTINGS }
}

export const saveSettings = async (settings: TestSettings) => {
  try {
    await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch (error) {
    log.error('[源测试] 保存设置失败:', error)
  }
}
