import { action, state } from '@/store/userApi'
import {
  addUserApi,
  getUserApiScript,
  removeUserApi as removeUserApiFromStore,
  setUserApiAllowShowUpdateAlert as setUserApiAllowShowUpdateAlertFromStore,
  setUserApiList as setUserApiListFromStore,
} from '@/utils/data'
import { destroy, destroyScript, loadScript } from '@/utils/nativeModules/userApi'
import { log as writeLog } from '@/utils/log'
import { getAllKeys, removeDataMultiple, saveDataMultiple } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'
import settingState from '@/store/setting/state'
import { updateSetting } from './common'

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
}

export type UserApiRuntimeApis = Partial<Record<LX.Source, UserApiAdapter>>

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

const ONLINE_SOURCES: LX.OnlineSource[] = ['kw', 'kg', 'tx', 'wy', 'mg']

export const getConfiguredUserApiId = (source: LX.OnlineSource): string => {
  const setting = settingState.setting
  const globalId = setting['common.apiSource']
  if (setting['common.apiSourceMode'] !== 'platform') return globalId
  return setting['common.apiSourceBySource'][source] || globalId
}

export const refreshUserApiRoutes = () => {
  const apis: UserApiRuntimeApis = {}
  const qualityList: LX.QualityList = {}
  for (const source of ONLINE_SOURCES) {
    const apiId = getConfiguredUserApiId(source)
    const runtime = runtimes.get(apiId)
    const adapter = runtime?.apis[source]
    const qualities = runtime?.qualityList[source]
    if (adapter) apis[source] = adapter
    if (qualities) qualityList[source] = qualities
  }
  global.lx.apis = apis as typeof global.lx.apis
  global.lx.qualityList = qualityList
}

export const getUserApiAdapter = (source: LX.OnlineSource): UserApiAdapter | undefined => {
  return runtimes.get(getConfiguredUserApiId(source))?.apis[source]
}
export const getUserApiAdapterById = (
  apiId: string,
  source: LX.OnlineSource
): UserApiAdapter | undefined => {
  return runtimes.get(apiId)?.apis[source]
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

const waitUntilReady = (apiId: string) => {
  if (runtimes.has(apiId)) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const waiters = readyWaiters.get(apiId) ?? []
    waiters.push({ resolve, reject })
    readyWaiters.set(apiId, waiters)
  })
}

export const setUserApi = async (apiId: string) => {
  if (runtimes.has(apiId)) return
  const target = state.list.find((api) => api.id === apiId)
  if (!target) throw new Error('api not found')
  const ready = waitUntilReady(apiId)
  if (!loadingIds.has(apiId)) {
    loadingIds.add(apiId)
    const script = await getUserApiScript(target.id)
    loadScript({ ...target, script })
  }
  await ready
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

export const importUserApi = async (script: string) => {
  const info = await addUserApi(script)
  action.addUserApi(info)
  await setUserApi(info.id)
}

export const removeUserApi = async (ids: string[]) => {
  const removedIds = [...ids]
  const list = await removeUserApiFromStore(ids)
  for (const id of removedIds) destroyUserApi(id)
  const availableIds = new Set(list.map((api) => api.id))
  const bySource = { ...settingState.setting['common.apiSourceBySource'] }
  let changed = false
  for (const source of ONLINE_SOURCES) {
    const id = bySource[source]
    if (id && !availableIds.has(id)) {
      delete bySource[source]
      changed = true
    }
  }
  if (changed) updateSetting({ 'common.apiSourceBySource': bySource })
  action.setUserApiList(list)
  refreshUserApiRoutes()
}

export const setUserApiAllowShowUpdateAlert = async (id: string, enable: boolean) => {
  await setUserApiAllowShowUpdateAlertFromStore(id, enable)
  action.setUserApiAllowShowUpdateAlert(id, enable)
}

export const reorderUserApi = async (list: LX.UserApi.UserApiInfo[]) => {
  const persisted = await setUserApiListFromStore(list)
  action.setUserApiList(persisted)
}

export const overwriteUserApis = async (data: {
  list: LX.UserApi.UserApiInfo[]
  scripts: Record<string, string>
}) => {
  const allKeys = await getAllKeys()
  const oldScriptKeys = allKeys.filter(
    (key) => key.startsWith(storageDataPrefix.userApi) && key !== storageDataPrefix.userApi
  )
  const newScriptIds = new Set(Object.keys(data.scripts ?? {}))
  const keysToRemove = oldScriptKeys.filter((key) => {
    const scriptId = key.substring(storageDataPrefix.userApi.length)
    return !newScriptIds.has(scriptId)
  })
  if (keysToRemove.length) await removeDataMultiple(keysToRemove)

  const saveTasks: Array<[string, unknown]> = [[storageDataPrefix.userApi, data.list]]
  for (const [id, script] of Object.entries(data.scripts ?? {})) {
    saveTasks.push([`${storageDataPrefix.userApi}${id}`, script])
  }
  await saveDataMultiple(saveTasks)
  destroyUserApi()
  action.setUserApiList(data.list)
  await Promise.allSettled(data.list.map((api) => setUserApi(api.id)))
}

export const log = {
  r_info(...params: unknown[]) {
    if (global.lx.isEnableLog) writeLog.info(...params)
  },
  r_warn(...params: unknown[]) {
    if (global.lx.isEnableLog) writeLog.warn(...params)
  },
  r_error(...params: unknown[]) {
    if (global.lx.isEnableLog) writeLog.error(...params)
  },
  log(...params: unknown[]) {
    if (global.lx.isEnableLog && global.lx.isEnableUserApiLog) writeLog.info(...params)
  },
  info(...params: unknown[]) {
    if (global.lx.isEnableLog && global.lx.isEnableUserApiLog) writeLog.info(...params)
  },
  warn(...params: unknown[]) {
    if (global.lx.isEnableLog && global.lx.isEnableUserApiLog) writeLog.warn(...params)
  },
  error(...params: unknown[]) {
    if (global.lx.isEnableLog && global.lx.isEnableUserApiLog) writeLog.error(...params)
  },
}
