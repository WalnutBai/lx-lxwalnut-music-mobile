import { Platform } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

const STORAGE_KEY = 'debug_fake_android_api'

const WARNING_SHOWN_KEY = 'android_version_warning_shown'

export const ANDROID_10_API = 29

export const getRealAndroidApi = (): number => {
  return Number(Platform.Version) || 0
}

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

export const setFakeAndroidApi = async (api: number | null): Promise<void> => {
  if (api == null) {
    await AsyncStorage.removeItem(STORAGE_KEY)
  } else {
    await AsyncStorage.setItem(STORAGE_KEY, String(api))
  }
}

export const getAndroidApi = async (): Promise<number> => {
  const fake = await getFakeAndroidApi()
  return fake ?? getRealAndroidApi()
}

export const isLowAndroidVersion = async (): Promise<boolean> => {
  return (await getAndroidApi()) < ANDROID_10_API
}

export const getAndroidVersionWarningShown = async (): Promise<boolean> => {
  try {
    return (await AsyncStorage.getItem(WARNING_SHOWN_KEY)) === '1'
  } catch {
    return false
  }
}

export const markAndroidVersionWarningShown = async (): Promise<void> => {
  try {
    await AsyncStorage.setItem(WARNING_SHOWN_KEY, '1')
  } catch {}
}
