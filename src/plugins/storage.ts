import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '@/utils/log'

const PART_MARKER = '@___PART_A___'
const LEGACY_MARKER = '@___PART___'
const keySplit = ','
const limit = 500000

const buildData = (key: string, value: any, datas: Array<[string, string]>) => {
  const valueStr = JSON.stringify(value)
  if (valueStr.length <= limit) {
    datas.push([key, valueStr])
    return
  }

  const partKeys: string[] = []
  for (let i = 0, len = Math.floor(valueStr.length / limit); i <= len; i++) {
    const partKey = `${PART_MARKER}${key}${i}`
    partKeys.push(partKey)
    datas.push([partKey, valueStr.substring(i * limit, (i + 1) * limit)])
  }
  datas.push([key, PART_MARKER + JSON.stringify(partKeys)])
}

const tryParse = <T>(raw: string, context?: string): T | null => {
  try {
    return JSON.parse(raw) as T
  } catch (e: any) {
    log.error(`STORAGE parse_failed stage=parse name=${context ?? 'unknown'} reason=${e.message}`)
    return null
  }
}

const parseMeta = (meta: string): string[] => {
  if (meta.startsWith(PART_MARKER)) {
    return tryParse<string[]>(meta.slice(PART_MARKER.length), 'parseMeta') ?? []
  }
  return meta.replace(LEGACY_MARKER, '').split(keySplit)
}

const handleGetData = async <T>(meta: string): Promise<T | null> => {
  const keys = parseMeta(meta)
  const datas = await AsyncStorage.multiGet(keys)
  return tryParse<T>(datas.map((data) => data[1]).join(''), keys[0])
}

export const saveData = async (key: string, value: any) => {
  const datas: Array<[string, string]> = []
  buildData(key, value, datas)

  let oldPartKeys: string[] = []
  try {
    const old = await AsyncStorage.getItem(key)
    if (old && (old.startsWith(PART_MARKER) || old.startsWith(LEGACY_MARKER))) {
      oldPartKeys = parseMeta(old)
    }
  } catch {
  }

  try {
    await AsyncStorage.multiSet(datas)
    const stale = oldPartKeys.filter((k) => !datas.some(([dk]) => dk === k))
    if (stale.length) {
      try {
        await AsyncStorage.multiRemove(stale)
      } catch {
        /* ignore */
      }
    }
  } catch (e: any) {
    log.error(`STORAGE save_data_failed stage=save name=${key} reason=${e.message}`)
    throw e
  }
}

export const getData = async <T = unknown>(key: string): Promise<T | null> => {
  let value: string | null
  try {
    value = await AsyncStorage.getItem(key)
  } catch (e: any) {
    log.error(`STORAGE get_data_failed stage=read name=${key} reason=${e.message}`)
    throw e
  }
  if (value == null) return value
  if (value.startsWith(PART_MARKER) || value.startsWith(LEGACY_MARKER)) {
    return handleGetData<T>(value)
  }
  return tryParse<T>(value, key)
}

export const removeData = async (key: string) => {
  let value: string | null
  try {
    value = await AsyncStorage.getItem(key)
  } catch (e: any) {
    log.error(`STORAGE remove_data_failed stage=remove name=${key} reason=${e.message}`)
    throw e
  }
  const toRemove = [key]
  if (value && (value.startsWith(PART_MARKER) || value.startsWith(LEGACY_MARKER))) {
    toRemove.push(...parseMeta(value))
  }
  try {
    await AsyncStorage.multiRemove(toRemove)
  } catch (e: any) {
    log.error(`STORAGE remove_data_failed stage=remove name=${key} reason=${e.message}`)
    throw e
  }
}

export const getAllKeys = async () => {
  let keys
  try {
    keys = await AsyncStorage.getAllKeys()
  } catch (e: any) {
    log.error(`STORAGE get_keys_failed stage=list_keys reason=${e.message}`)
    throw e
  }

  return keys
}

export const getDataMultiple = async <T extends readonly string[]>(keys: T) => {
  type RawData = { [K in keyof T]: [T[K], string | null] }
  let datas: RawData
  try {
    datas = (await AsyncStorage.multiGet(keys)) as RawData
  } catch (e: any) {
    log.error(`STORAGE get_data_failed stage=multi_read reason=${e.message}`)
    throw e
  }
  const promises: Array<Promise<unknown>> = []
  for (const [key, value] of datas) {
    if (value && (value.startsWith(PART_MARKER) || value.startsWith(LEGACY_MARKER))) {
      promises.push(handleGetData(value))
    } else {
      promises.push(Promise.resolve(value ? tryParse(value, key) : value))
    }
  }
  return Promise.all(promises).then((values) => {
    return datas.map(([key], index) => [key, values[index]]) as { [K in keyof T]: [T[K], unknown] }
  })
}

export const exportDataSnapshot = async (exclude: (key: string) => boolean = () => false) => {
  const keys = (await getAllKeys()).filter(
    (key) => !key.startsWith(PART_MARKER) && !key.startsWith(LEGACY_MARKER) && !exclude(key)
  )
  const entries = await Promise.all(
    keys.map(async (key) => {
      const raw = await AsyncStorage.getItem(key)
      if (raw == null) return [key, null] as [string, unknown]
      if (raw.startsWith(PART_MARKER) || raw.startsWith(LEGACY_MARKER)) {
        return [key, await getData(key)] as [string, unknown]
      }
      const parsed = tryParse<unknown>(raw, key)
      return [key, parsed === null ? { __lxRawStorageValue: raw } : parsed] as [string, unknown]
    })
  )
  return Object.fromEntries(entries.filter(([, value]) => value !== null))
}

export const importDataSnapshot = async (
  snapshot: Record<string, unknown>,
  exclude: (key: string) => boolean = () => false
) => {
  const jsonEntries: Array<[string, unknown]> = []
  const rawEntries: Array<[string, string]> = []
  for (const [key, value] of Object.entries(snapshot)) {
    if (exclude(key)) continue
    if (
      value &&
      typeof value === 'object' &&
      Object.keys(value).length === 1 &&
      '__lxRawStorageValue' in value &&
      typeof value.__lxRawStorageValue === 'string'
    ) {
      rawEntries.push([key, value.__lxRawStorageValue])
    } else {
      jsonEntries.push([key, value])
    }
  }
  if (jsonEntries.length) await saveDataMultiple(jsonEntries)
  if (rawEntries.length) await AsyncStorage.multiSet(rawEntries)
}

export const saveDataMultiple = async (datas: Array<[string, any]>) => {
  const allData: Array<[string, string]> = []
  for (const [key, value] of datas) {
    buildData(key, value, allData)
  }
  try {
    await AsyncStorage.multiSet(allData)
  } catch (e: any) {
    log.error(`STORAGE save_data_failed stage=multi_save reason=${e.message}`)
    throw e
  }
}

export const removeDataMultiple = async (keys: string[]) => {
  if (!keys.length) return
  const datas = await AsyncStorage.multiGet(keys)
  const allKeys: string[] = []
  for (const [key, value] of datas) {
    allKeys.push(key)
    if (value && (value.startsWith(PART_MARKER) || value.startsWith(LEGACY_MARKER))) {
      allKeys.push(...parseMeta(value))
    }
  }
  try {
    await AsyncStorage.multiRemove(allKeys)
  } catch (e: any) {
    log.error(`STORAGE remove_data_failed stage=multi_remove reason=${e.message}`)
    throw e
  }
}

export const clearAll = async () => {
  try {
    await AsyncStorage.clear()
  } catch (e: any) {
    log.error(`STORAGE clear_all_failed stage=clear reason=${e.message}`)
    throw e
  }
}

export { useAsyncStorage } from '@react-native-async-storage/async-storage'
