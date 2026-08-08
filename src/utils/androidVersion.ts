import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

const STORAGE_KEY = 'debug_fake_android_api'

/** 低安卓版本兼容性警告弹窗「已提醒过」标记（只提醒一次） */
const WARNING_SHOWN_KEY = 'android_version_warning_shown'

/**
 * Android 10 对应的 API level（Android < 10 即 API < 29）
 */
export const ANDROID_10_API = 29

/**
 * 获取真实的 Android API level
 */
export const getRealAndroidApi = (): number => {
  return Number(Platform.Version) || 0
}

/**
 * 获取调试面板设置的伪装 Android API level
 */
export const getFakeAndroidApi = async (): Promise<number | null> => {
  try {
    const v = await AsyncStorage.getItem(STORAGE_KEY)
    if (v == null || v === '') return null
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

/**
 * 设置/清除伪装 Android API level（传 null 清除）
 */
export const setFakeAndroidApi = async (api: number | null): Promise<void> => {
  if (api == null) {
    await AsyncStorage.removeItem(STORAGE_KEY)
  } else {
    await AsyncStorage.setItem(STORAGE_KEY, String(api))
  }
}

/**
 * 获取当前生效的 Android API level（优先伪装值，否则真实值）
 */
export const getAndroidApi = async (): Promise<number> => {
  const fake = await getFakeAndroidApi()
  return fake ?? getRealAndroidApi()
}

/**
 * 判断当前（含伪装）是否为低版本 Android（< Android 10，即 API < 29）
 */
export const isLowAndroidVersion = async (): Promise<boolean> => {
  return (await getAndroidApi()) < ANDROID_10_API
}

/**
 * 是否已提醒过低安卓版本兼容性警告（true = 已提醒过，不再弹）
 */
export const getAndroidVersionWarningShown = async (): Promise<boolean> => {
  try {
    return (await AsyncStorage.getItem(WARNING_SHOWN_KEY)) === '1'
  } catch {
    return false
  }
}

/**
 * 标记低安卓版本兼容性警告已提醒（用户关闭弹窗后写入，只提醒一次）
 */
export const markAndroidVersionWarningShown = async (): Promise<void> => {
  try {
    await AsyncStorage.setItem(WARNING_SHOWN_KEY, '1')
  } catch {}
}
