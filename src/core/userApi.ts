import { action, state } from '@/store/userApi'
import {
  addUserApi,
  getUserApiList,
  getUserApiScript,
  removeUserApi as removeUserApiFromStore,
  replaceUserApiListCache,
  replaceUserApiScript,
  setUserApiAllowShowUpdateAlert as setUserApiAllowShowUpdateAlertFromStore,
  setUserApiIgnoredUpdate as setUserApiIgnoredUpdateFromStore,
  setUserApiList as setUserApiListFromStore,
  updateUserApiMeta,
} from '@/utils/data'
import { runUserApiUpdates } from '@/utils/userApiImport'
import { httpFetch } from '@/utils/request'
import { destroy, destroyScript, loadScript, supportsMultiUserApi, updateScriptInfo } from '@/utils/nativeModules/userApi'
import { log as writeLog } from '@/utils/log'
import { toast } from '@/utils/tools'
import { getAllKeys, removeDataMultiple, saveDataMultiple } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'
import settingState from '@/store/setting/state'
import { updateSetting } from './common'
import { planApiSourceReconcile } from './apiSourceReconcile'
import { isLinglanEnabled, LINGLAN_AM_QUALITYS } from './linglanApi'
import { isBuiltinAmEnabled } from './amBuiltin'

export type UserApiAmMeta = {
  keyEndpoint?: string
  codec?: string
  kind?: string
  adamId?: string
}

export type UserApiAdapter = {
  getMusicUrl?: (
    songInfo: LX.Music.MusicInfo,
    quality: LX.Quality
  ) => {
    canceleFn: () => void
    promise: Promise<{
      type: LX.Quality
      url: string
      isQualityFallback: boolean
      ekey?: string
      format?: string
      amMeta?: UserApiAmMeta
    }>
  }
  getLyric?: (songInfo: LX.Music.MusicInfo) => {
    canceleFn: () => void
    promise: Promise<unknown>
  }
  getPic?: (songInfo: LX.Music.MusicInfo) => {
    canceleFn: () => void
    promise: Promise<unknown>
  }
  search?: (params: { keyword: string; page?: number; limit?: number }) => {
    promise: Promise<unknown>
  }
}

/**
 * 能被插件接管的平台。
 *
 * 汽水音乐（qs）比较特殊：它本身有内置取流实现，插件只是可选加速/补全，
 * 所以 qs 允许出现在插件源列表里，但调用方必须保留内置回退。
 * joox 有内置实现，默认不参与平台固定插件；am 没有内置实现，必须由插件提供。
 */
export type UserApiSource = LX.OnlineSource | 'qs' | 'joox' | 'am'

export type UserApiRuntimeApis = Partial<Record<UserApiSource, UserApiAdapter>>

type Runtime = {
  apis: UserApiRuntimeApis
  qualityList: LX.QualityList
}

type ReadyWaiter = {
  resolve: () => void
  reject: (error: Error) => void
}

const runtimes = new Map<string, Runtime>()
const readyWaiters = new Map<string, ReadyWaiter[]>()
const loadingIds = new Set<string>()

const ONLINE_SOURCES: UserApiSource[] = ['kw', 'kg', 'tx', 'wy', 'mg', 'qs', 'joox', 'am']

export const getConfiguredUserApiId = (source: UserApiSource): string => {
  const setting = settingState.setting
  const globalId = setting['common.apiSource']
  if (setting['common.apiSourceMode'] !== 'platform') return source === 'joox' ? 'builtin' : globalId
  const bySource = setting['common.apiSourceBySource'] as Partial<Record<string, string>>
  return bySource[source] || (source === 'joox' ? 'builtin' : globalId)
}

export const resolveUserApiAdapter = (
  source: UserApiSource
): { id: string; adapter?: UserApiAdapter; isFallback: boolean } => {
  const setting = settingState.setting
  const globalId = setting['common.apiSource']
  const pinned =
    setting['common.apiSourceMode'] === 'platform'
      ? (setting['common.apiSourceBySource'] as Partial<Record<string, string>>)[source]
      : undefined

  // 调试：把脚本收到的 songInfo / quality 和它返回的结果打到调试面板
  const wrap = (id: string, adapter?: UserApiAdapter): UserApiAdapter | undefined => {
    if (!adapter || typeof adapter.getMusicUrl !== 'function') return adapter
    const original = adapter.getMusicUrl.bind(adapter)
    return {
      ...adapter,
      getMusicUrl(songInfo, quality) {
        const info = songInfo as unknown as Record<string, unknown>
        console.log(
          `[USER_API][req] id=${id} source=${String(info?.source)} quality=${String(quality)} ` +
            `songmid=${String(info?.songmid)} hash=${String(info?.hash)} ` +
            `keys=${Object.keys(info || {}).join(',')}`
        )
        const result = original(songInfo, quality)
        Promise.resolve(result?.promise)
          .then((value) => {
            console.log(`[USER_API][res] id=${id} -> ` + JSON.stringify(value))
          })
          .catch((error) => {
            console.log(`[USER_API][err] id=${id} -> ` + String((error as Error)?.message || error))
          })
        return result
      },
    }
  }

  if (source === 'joox' && (!pinned || pinned === 'builtin')) {
    return { id: 'builtin', adapter: undefined, isFallback: false }
  }
  if (pinned && pinned !== globalId) {
    if (pinned === 'linglan_api' && setting['common.linglanApiEnabled'] !== false)
      return { id: pinned, adapter: undefined, isFallback: false }
    const pinnedAdapter = runtimes.get(pinned)?.apis[source]
    if (pinnedAdapter) {
      return { id: pinned, adapter: wrap(pinned, pinnedAdapter), isFallback: false }
    }
    const fallbackAdapter = runtimes.get(globalId)?.apis[source]
    if (fallbackAdapter) {
      console.log(
        `[PLUGIN][route] pinned_plugin=${pinned} unsupported_source=${source} fallback_to_default=${globalId}`
      )
      return { id: globalId, adapter: wrap(globalId, fallbackAdapter), isFallback: true }
    }
    return { id: pinned, adapter: undefined, isFallback: false }
  }
  const resolvedId = pinned || globalId
  return {
    id: resolvedId,
    adapter: wrap(resolvedId, runtimes.get(resolvedId)?.apis[source]),
    isFallback: false,
  }
}

export const refreshUserApiRoutes = () => {
  const apis: UserApiRuntimeApis = {}
  const qualityList: LX.QualityList = {}
  for (const source of ONLINE_SOURCES) {
    const { adapter, isFallback } = resolveUserApiAdapter(source)
    if (!adapter) continue
    apis[source] = adapter
    if (!isFallback) {
      const apiId = getConfiguredUserApiId(source)
      const qualities = runtimes.get(apiId)?.qualityList[source]
      if (qualities) qualityList[source] = qualities
    } else {
      const globalId = settingState.setting['common.apiSource']
      const qualities = runtimes.get(globalId)?.qualityList[source]
      if (qualities) qualityList[source] = qualities
    }
  }
  // qs 即使没有插件也要有音质表，否则 qs 歌曲存进列表后会显示成“不支持”
  if (!qualityList.qs) qualityList.qs = ['320k', '128k']
  // 聆澜 API Key 配置后，AM 由 App 内置取流，音质表一次性给全；
  // 未配置时回退到插件提供的 am 音质表。
  if ((isBuiltinAmEnabled() || isLinglanEnabled()) && !/^user_api/.test(resolveUserApiAdapter('am').id)) qualityList.am = [...LINGLAN_AM_QUALITYS]

  global.lx.apis = apis as unknown as typeof global.lx.apis
  global.lx.qualityList = qualityList
}

export const getUserApiAdapter = (source: UserApiSource): UserApiAdapter | undefined => {
  return runtimes.get(getConfiguredUserApiId(source))?.apis[source]
}
export const getUserApiAdapterById = (
  apiId: string,
  source: UserApiSource
): UserApiAdapter | undefined => {
  return runtimes.get(apiId)?.apis[source]
}

const PLAY_READY_TIMEOUT = 8_000

export const waitUserApiSourceReady = async (
  source: UserApiSource,
  timeoutMs = PLAY_READY_TIMEOUT
): Promise<boolean> => {
  // 哔哩哔哩没有插件概念，内置实现直接取流
  if ((source as string) === 'bilibili') return true
  // 汽水/JOOX 有内置取流兜底：插件没就绪/初始化失败时可以退回内置实现，不能拦播放
  const hasBuiltinFallback = source === 'qs' || (source as string) === 'joox'
  if (!/^user_api/.test(getConfiguredUserApiId(source))) return true
  const resolved = resolveUserApiAdapter(source)
  if (resolved.adapter) return true
  // 汽水/JOOX：插件已经加载完却没声明该源，说明它本来就不支持，直接走内置，不要白等 8 秒
  if (hasBuiltinFallback && !loadingIds.has(resolved.id)) return true
  if (!state.list.some((api) => api.id === resolved.id)) return true
  try {
    console.log(
      `[PLAYER][gate] ${source} user_plugin_not_ready wait_start timeout_ms=${timeoutMs} plugin=${resolved.id}`
    )
    const waitStartAt = Date.now()
    await waitUntilReady(resolved.id, timeoutMs)
    console.log(`[PLAYER][gate] ${source} plugin_ready waited_ms=${Date.now() - waitStartAt}`)
    return true
  } catch {
    console.log(
      `[PLAYER][gate] ${source} plugin_wait_failed reason=init_failed_or_timeout action=${
        hasBuiltinFallback ? 'use_builtin' : 'delegate_failure_policy'
      }`
    )
    return hasBuiltinFallback
  }
}

export const registerUserApiRuntime = (
  apiId: string,
  apis: UserApiRuntimeApis,
  qualityList: LX.QualityList
) => {
  runtimes.set(apiId, { apis, qualityList })
  loadingIds.delete(apiId)
  for (const waiter of readyWaiters.get(apiId) ?? []) waiter.resolve()
  readyWaiters.delete(apiId)
  refreshUserApiRoutes()
}

export const rejectUserApiRuntime = (apiId: string, error: Error) => {
  loadingIds.delete(apiId)
  for (const waiter of readyWaiters.get(apiId) ?? []) waiter.reject(error)
  readyWaiters.delete(apiId)
}

const READY_TIMEOUT = 10_000

const waitUntilReady = (apiId: string, timeoutMs = READY_TIMEOUT): Promise<void> => {
  if (runtimes.has(apiId)) return Promise.resolve()
  const ready = new Promise<void>((resolve, reject) => {
    const waiters = readyWaiters.get(apiId) ?? []
    waiters.push({ resolve, reject })
    readyWaiters.set(apiId, waiters)
  })
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => {
      loadingIds.delete(apiId)
      reject(new Error('plugin initialization timeout'))
    }, timeoutMs)
  })
  return Promise.race([ready, timeout])
}

export const setUserApi = async (apiId: string, waitReady = true) => {
  if (runtimes.has(apiId)) return
  const target = state.list.find((api) => api.id === apiId)
  if (!target) throw new Error('api not found')
  const ready = waitReady ? waitUntilReady(apiId) : null
  if (!loadingIds.has(apiId)) {
    loadingIds.add(apiId)
    const script = await getUserApiScript(target.id)
    loadScript({ ...target, script })
  }
  if (ready) await ready
}

export const destroyUserApi = (apiId?: string) => {
  if (apiId) {
    runtimes.delete(apiId)
    loadingIds.delete(apiId)
    destroyScript(apiId)
  } else {
    runtimes.clear()
    loadingIds.clear()
    destroy()
  }
  refreshUserApiRoutes()
}

export const setUserApiStatus: (typeof action)['setStatus'] = (status, message) => {
  action.setStatus(status, message)
}

export const setUserApiList: (typeof action)['setUserApiList'] = (list) => {
  action.setUserApiList(list)
}

// Source writes and the in-memory list must commit in the same order.
let userApiStorageTail: Promise<unknown> = Promise.resolve()
const withUserApiStorage = <T>(task: () => Promise<T>): Promise<T> => {
  const result = userApiStorageTail.then(task)
  userApiStorageTail = result.catch(() => {})
  return result
}

export const importUserApi = async (script: string, sourceUrl?: string) => {
  const id = await withUserApiStorage(async () => {
    const info = await addUserApi(script)
    if (!info) return null
    action.addUserApi(info)
    if (sourceUrl) {
      try {
        await updateUserApiMeta(info.id, { sourceUrl })
        action.setUserApiList([...state.list])
      } catch (error) {
        writeLog.warn('[UserAPI] ', 'failed to record source url', error)
      }
    }
    global.app_event.webdavSyncChanged('userApis')
    return info.id
  })
  if (!id) return false
  await setUserApi(id)
  return true
}

export const hasUserApiRuntime = (apiId: string) => runtimes.has(apiId) || loadingIds.has(apiId)

export const updateUserApiSourceUrl = (id: string, sourceUrl: string) => withUserApiStorage(async () => {
  const list = await updateUserApiMeta(id, { sourceUrl })
  action.setUserApiList(list)
  return list
})

export const setUserApiAutoUpdate = (id: string, enable: boolean) => withUserApiStorage(async () => {
  const list = await updateUserApiMeta(id, { autoUpdate: enable })
  action.setUserApiList(list)
  return list
})

export const replaceUserApiScriptContent = (
  id: string,
  script: string
): Promise<{
  changed: boolean
  apiInfo: LX.UserApi.UserApiInfo
  apiList: LX.UserApi.UserApiInfo[]
}> => withUserApiStorage(async () => {
  const result = await replaceUserApiScript(id, script)
  action.setUserApiList(result.apiList)
  if (result.changed) {
    global.app_event.webdavSyncChanged('userApis')
    if (hasUserApiRuntime(id)) {
      destroyUserApi(id)
      await setUserApi(id, false)
    }
  }
  return result
})

export const updateUserApisFromUrls = async (targetIds?: string[]) => {
  const targets = targetIds?.length
    ? state.list.filter((api) => targetIds.includes(api.id))
    : state.list
  return runUserApiUpdates<LX.UserApi.UserApiInfo>({
    apis: targets,
    fetchScript: (url) => httpFetch(url, { method: 'get', skipBusinessCheck: true }),
    replaceScript: async (id, script) => {
      const result = await replaceUserApiScriptContent(id, script)
      return { changed: result.changed, apiInfo: result.apiInfo }
    },
  })
}

const reconcileApiSourceSettings = (list: LX.UserApi.UserApiInfo[]) => {
  const plan = planApiSourceReconcile({
    list,
    sources: ONLINE_SOURCES as unknown as string[],
    state: {
      currentApiSource: settingState.setting['common.apiSource'],
      apiSourceBySource: settingState.setting['common.apiSourceBySource'] ?? {},
    },
  })

  if (plan.nextApiSourceBySource) {
    updateSetting({ 'common.apiSourceBySource': plan.nextApiSourceBySource })
  }
  if (plan.nextApiSource !== undefined) {
    const { setApiSource } = require('./apiSource') as typeof import('./apiSource')
    setApiSource(plan.nextApiSource)
  }
}

export const removeUserApi = (ids: string[]) => withUserApiStorage(async () => {
  const removedIds = [...ids]
  const list = await removeUserApiFromStore(ids)
  for (const id of removedIds) destroyUserApi(id)
  action.setUserApiList(list)
  reconcileApiSourceSettings(list)
  refreshUserApiRoutes()
  global.app_event.webdavSyncChanged('userApis')
})

export const setUserApiAllowShowUpdateAlert = (id: string, enable: boolean) => withUserApiStorage(async () => {
  await setUserApiAllowShowUpdateAlertFromStore(id, enable)
  action.setUserApiAllowShowUpdateAlert(id, enable)
})

export const setUserApiIgnoredUpdate = (id: string, signature: string | null) => withUserApiStorage(async () => {
  await setUserApiIgnoredUpdateFromStore(id, signature)
  action.setUserApiIgnoredUpdate(id, signature || undefined)
  updateScriptInfo(id, { ignoredUpdateSignature: signature || undefined })
})

export const reorderUserApi = (list: LX.UserApi.UserApiInfo[]) => {
  const requested = [...new Set(list.map(({ id }) => id))]
  return withUserApiStorage(async () => {
    const current = new Map(state.list.map(api => [api.id, api]))
    const ordered = requested.flatMap(id => {
      const row = current.get(id)
      return row ? [row] : []
    })
    const affected = new Set(ordered.map(({ id }) => id))
    let index = 0
    const next = state.list.map(row => affected.has(row.id) ? ordered[index++] : row)
    if (next.every((row, position) => row.id === state.list[position].id)) return
    const persisted = await setUserApiListFromStore(next)
    action.setUserApiList(persisted)
    global.app_event.webdavSyncChanged('userApis')
  })
}

type UserApiBackup = {
  list: LX.UserApi.UserApiInfo[]
  scripts: Record<string, string>
}

export const getUserApiBackupSnapshot = (strict = false, expectStored?: boolean, allowDamagedScripts = false): Promise<UserApiBackup> => withUserApiStorage(async () => {
  const list = (await getUserApiList(strict, expectStored)).map(row => ({ ...row }))
  const scripts = Object.fromEntries(await Promise.all(
    list.map(async ({ id }) => {
      const script = await getUserApiScript(id, strict && !allowDamagedScripts)
      return [id, allowDamagedScripts && typeof script !== 'string' ? '' : script] as const
    })
  ))
  return { list, scripts }
})

const getRemovedScriptKeys = async (data: UserApiBackup) => {
  const allKeys = await getAllKeys()
  const newScriptIds = new Set(Object.keys(data.scripts ?? {}))
  return allKeys.filter((key) => key.startsWith(storageDataPrefix.userApi) &&
    key !== storageDataPrefix.userApi && !newScriptIds.has(key.substring(storageDataPrefix.userApi.length)))
}

const persistUserApiBackup = async (
  data: UserApiBackup,
  previous?: Record<string, string>,
  beforeWrite?: () => void
) => {
  const saveTasks: Array<[string, unknown]> = [[storageDataPrefix.userApi, data.list]]
  for (const [id, script] of Object.entries(data.scripts ?? {})) {
    if (!previous || previous[id] !== script) saveTasks.push([`${storageDataPrefix.userApi}${id}`, script])
  }
  await saveDataMultiple(saveTasks, beforeWrite)
  replaceUserApiListCache(data.list)
}

export const overwriteUserApis = (data: UserApiBackup) => withUserApiStorage(async () => {
  const keysToRemove = await getRemovedScriptKeys(data)
  if (keysToRemove.length) await removeDataMultiple(keysToRemove)
  await persistUserApiBackup(data)
  destroyUserApi()
  action.setUserApiList(data.list)
  await Promise.allSettled(data.list.map((api) => setUserApi(api.id)))
  reconcileApiSourceSettings(data.list)
  global.app_event.webdavSyncChanged('userApis')
})

export const applySyncedUserApis = (
  data: UserApiBackup,
  previous: Record<string, string>,
  isCurrent: () => boolean = () => true
) => withUserApiStorage(async () => {
  const keysToRemove = await getRemovedScriptKeys(data)
  const ensureCurrent = () => {
    if (!isCurrent()) throw new Error('自定义音源已变化，请重新同步')
  }
  ensureCurrent()
  const currentById = new Map(state.list.map(row => [row.id, row]))
  const list = data.list.map(row => {
    const current = currentById.get(row.id)
    if (!current) return row
    const { allowShowUpdateAlert, autoUpdate, ignoredUpdateSignature, sourceUrl } = current
    return { ...row, allowShowUpdateAlert, autoUpdate, ignoredUpdateSignature, sourceUrl }
  })
  await persistUserApiBackup({ ...data, list }, previous, ensureCurrent)
  const currentId = settingState.setting['common.apiSource']
  const current = state.list.find(api => api.id === currentId)
  const nextIds = new Set(list.map(api => api.id))
  const configuredIds = new Set([currentId])
  if (supportsMultiUserApi) {
    for (const source of ONLINE_SOURCES) configuredIds.add(getConfiguredUserApiId(source))
  }
  const refreshIds = list.filter(({ id }) =>
    Object.prototype.hasOwnProperty.call(previous, id) &&
    previous[id] !== data.scripts[id] && (hasUserApiRuntime(id) || configuredIds.has(id))
  ).map(({ id }) => id)
  const removed = state.list.filter(api => !nextIds.has(api.id))
  for (const { id } of removed) destroyUserApi(id)
  for (const id of refreshIds) destroyUserApi(id)
  action.setUserApiList(list)
  if (removed.length) reconcileApiSourceSettings(list)
  refreshUserApiRoutes()
  if (current && !nextIds.has(current.id)) {
    const nextId = settingState.setting['common.apiSource']
    const next = list.find(api => api.id === nextId)
    toast(next ? `[${current.name}]已在云端移除，已自动选择[${next.name}]` : `[${current.name}]已在云端移除，请重新选择音源`)
  }
  await Promise.allSettled(refreshIds.map(id => setUserApi(id, false)))
  if (keysToRemove.length && isCurrent()) {
    try {
      await removeDataMultiple(keysToRemove)
    } catch (error) {
      writeLog.warn('[UserAPI] ', 'failed to remove unused source scripts', error)
    }
  }
})

export const log = {
  r_info(..._params: unknown[]) {},
  r_warn(...params: unknown[]) {
    writeLog.warn('[UserAPI] ', ...params)
  },
  r_error(...params: unknown[]) {
    writeLog.error('[UserAPI] ', ...params)
  },
  log(..._params: unknown[]) {},
  info(..._params: unknown[]) {},
  warn(...params: unknown[]) {
    if (global.lx.isEnableLog && global.lx.isEnableAccountLog)
      writeLog.warn('[UserAPI] ', ...params)
  },
  error(...params: unknown[]) {
    writeLog.error('[UserAPI] ', ...params)
  },
}
