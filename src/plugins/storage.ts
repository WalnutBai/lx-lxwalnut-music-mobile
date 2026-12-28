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

export class StorageCorruptionError extends Error {}

const parseMeta = (meta: string, key: string): string[] => {
  const marker = meta.startsWith(PART_MARKER) ? PART_MARKER : LEGACY_MARKER
  const keys = marker === PART_MARKER
    ? tryParse<unknown>(meta.slice(marker.length), 'parseMeta')
    : meta.slice(marker.length).split(keySplit)
  // A damaged manifest must never read or remove another record's keys.
  return Array.isArray(keys) && keys.every((part, index) => part === marker + key + index) ? keys : []
}

const handleGetData = async <T>(meta: string, key: string): Promise<T | null> => {
  const keys = parseMeta(meta, key)
  if (!keys.length) return null
  const datas = await AsyncStorage.multiGet(keys)
  const missing = datas.filter(([, value]) => value == null).map(([key]) => key)
  if (missing.length) {
    log.error(
      `STORAGE read_partial stage=read name=${keys[0]} missing=${missing.length} keys=${missing.join('|')}`
    )
    return null
  }
  return tryParse<T>(datas.map((data) => data[1]).join(''), keys[0])
}

export const saveData = async (key: string, value: any) => {
  const datas: Array<[string, string]> = []
  buildData(key, value, datas)

  let oldPartKeys: string[] = []
  try {
    const old = await AsyncStorage.getItem(key)
    if (old && (old.startsWith(PART_MARKER) || old.startsWith(LEGACY_MARKER))) {
      oldPartKeys = parseMeta(old, key)
    }
  } catch {}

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

export const getData = async <T = unknown>(key: string, strict = false): Promise<T | null> => {
  let value: string | null
  try {
    value = await AsyncStorage.getItem(key)
  } catch (e: any) {
    log.error(`STORAGE get_data_failed stage=read name=${key} reason=${e.message}`)
    throw e
  }
  if (value == null) return value
  if (value.startsWith(PART_MARKER) || value.startsWith(LEGACY_MARKER)) {
    const result = await handleGetData<T>(value, key)
    if (strict && result == null) throw new StorageCorruptionError(`Invalid storage data: ${key}`)
    return result
  }
  const result = tryParse<T>(value, key)
  if (strict && result == null) throw new StorageCorruptionError(`Invalid storage data: ${key}`)
  return result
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
    toRemove.push(...parseMeta(value, key))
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
      promises.push(handleGetData(value, key))
    } else {
      promises.push(Promise.resolve(value ? tryParse(value, key) : value))
    }
  }
  return Promise.all(promises).then((values) => {
    return datas.map(([key], index) => [key, values[index]]) as { [K in keyof T]: [T[K], unknown] }
  })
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

export const saveDataMultiple = async (datas: Array<[string, any]>, beforeWrite?: () => void) => {
  const allData: Array<[string, string]> = []
  for (const [key, value] of datas) {
    buildData(key, value, allData)
  }

  let oldPartKeys: string[] = []
  try {
    const olds = await AsyncStorage.multiGet(datas.map(([key]) => key))
    for (const [key, old] of olds) {
      if (old && (old.startsWith(PART_MARKER) || old.startsWith(LEGACY_MARKER))) {
        oldPartKeys.push(...parseMeta(old, key))
      }
    }
  } catch (error) {
    if (beforeWrite) throw error
  }

  beforeWrite?.()
  try {
    await AsyncStorage.multiSet(allData)
    const stale = oldPartKeys.filter((k) => !allData.some(([dk]) => dk === k))
    if (stale.length) {
      try {
        await AsyncStorage.multiRemove(stale)
      } catch {
        /* ignore */
      }
    }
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
      allKeys.push(...parseMeta(value, key))
    }
  }
  try {
    await AsyncStorage.multiRemove(allKeys)
  } catch (e: any) {
    log.error(`STORAGE remove_data_failed stage=multi_remove reason=${e.message}`)
    throw e
  }
}

export { useAsyncStorage } from '@react-native-async-storage/async-storage'
