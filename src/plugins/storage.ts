import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '@/utils/log'

/**
 * 分片存储说明
 * - 单条数据 <= limit(500000) 字符：直接以 key 存整段 JSON，读取天然原子。
 * - 超过 limit：拆成多片，主 key 的值写成 `PART_MARKER + JSON.stringify(分片key数组)`。
 * - PART_MARKER = '@___PART_A___'（新格式）；LEGACY_MARKER = '@___PART___'（旧格式，逗号分隔列表）。
 *   注意：PART_MARKER 也以 LEGACY_MARKER 开头，故所有「是否分片」判断必须先查 PART_MARKER，
 *   否则新格式会被误判为旧格式导致读取失败（历史曾因此丢数据）。
 */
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

/**
 * 安全 JSON 解析：损坏/旧版本不兼容数据解析失败时返回 null 而不是向上抛。
 * ⚠️ 铁律：storage 读取的解析失败绝不能中断上层初始化（曾导致部分用户 Init Failed），
 * 由调用方以「null → 默认值」回落。context 传 key 用于日志定位（不截断）。
 */
const tryParse = <T>(raw: string, context?: string): T | null => {
  try {
    return JSON.parse(raw) as T
  } catch (e: any) {
    log.error(`STORAGE parse_failed stage=parse name=${context ?? 'unknown'} reason=${e.message}`)
    return null
  }
}

/** 从主 key 的值解析出分片 key 数组（兼容新旧两种格式）；meta 损坏时按「无分片」处理 */
const parseMeta = (meta: string): string[] => {
  if (meta.startsWith(PART_MARKER)) {
    return tryParse<string[]>(meta.slice(PART_MARKER.length), 'parseMeta') ?? []
  }
  // 旧版：LEGACY_MARKER + "key0,key1,..."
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

  // 读取旧分片 key，仅用于写成功后清理，不影响本次写入安全性
  let oldPartKeys: string[] = []
  try {
    const old = await AsyncStorage.getItem(key)
    if (old && (old.startsWith(PART_MARKER) || old.startsWith(LEGACY_MARKER))) {
      oldPartKeys = parseMeta(old)
    }
  } catch {
    /* 读旧指针失败不影响写入 */
  }

  try {
    // 关键：分片与新主指针在同一次 multiSet 内写入，主 key 绝不会被先删除；
    // 即使写入中途进程被杀（如重载），旧主指针 + 旧分片仍在，数据完整可读。
    await AsyncStorage.multiSet(datas)
    // 写成功后再清理不再使用的旧分片（失败无妨，仅残留少量空间）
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
