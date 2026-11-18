import { action, state } from '@/store/userApi'
import {
  addUserApi,
  getUserApiScript,
  removeUserApi as removeUserApiFromStore,
  replaceUserApiListCache,
  setUserApiAllowShowUpdateAlert as setUserApiAllowShowUpdateAlertFromStore,
  setUserApiIgnoredUpdate as setUserApiIgnoredUpdateFromStore,
  setUserApiList as setUserApiListFromStore,
} from '@/utils/data'
import { destroy, destroyScript, loadScript, updateScriptInfo } from '@/utils/nativeModules/userApi'
import { log as writeLog } from '@/utils/log'
import { getAllKeys, removeDataMultiple, saveDataMultiple } from '@/plugins/storage'
import { storageDataPrefix } from '@/config/constant'
import settingState from '@/store/setting/state'
import { updateSetting } from './common'
import { planApiSourceReconcile } from './apiSourceReconcile'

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
      /** QMC 加密音质：插件返回的 ekey 与加密格式，缺一不可解密 */
      ekey?: string
      format?: string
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

export const resolveUserApiAdapter = (
  source: LX.OnlineSource
): { id: string; adapter?: UserApiAdapter; isFallback: boolean } => {
  const setting = settingState.setting
  const globalId = setting['common.apiSource']
  const pinned =
    setting['common.apiSourceMode'] === 'platform'
      ? setting['common.apiSourceBySource'][source]
      : undefined
  if (pinned && pinned !== globalId) {
    const pinnedAdapter = runtimes.get(pinned)?.apis[source]
    if (pinnedAdapter) return { id: pinned, adapter: pinnedAdapter, isFallback: false }
    const fallbackAdapter = runtimes.get(globalId)?.apis[source]
    if (fallbackAdapter) {
      console.log(
        `[PLUGIN][route] pinned_plugin=${pinned} unsupported_source=${source} fallback_to_default=${globalId}`
      )
      return { id: globalId, adapter: fallbackAdapter, isFallback: true }
    }
    return { id: pinned, adapter: undefined, isFallback: false }
  }
  return {
    id: pinned || globalId,
    adapter: runtimes.get(pinned || globalId)?.apis[source],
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

const PLAY_READY_TIMEOUT = 8_000

export const waitUserApiSourceReady = async (
  source: LX.OnlineSource,
  timeoutMs = PLAY_READY_TIMEOUT
): Promise<boolean> => {
  if (source === 'bilibili') return true
  if (!/^user_api/.test(getConfiguredUserApiId(source))) return true
  const resolved = resolveUserApiAdapter(source)
  if (resolved.adapter) return true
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
    console.log(`[PLAYER][gate] ${source} plugin_wait_failed reason=init_failed_or_timeout action=delegate_failure_policy`)
    return false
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

export const importUserApi = async (script: string) => {
  const info = await addUserApi(script)
  action.addUserApi(info)
  await setUserApi(info.id)
  global.app_event.webdavSyncChanged('settings')
}

/**
 * 让「音源相关设置」与当前可用的插件列表保持一致。
 * 删除插件、WebDAV 恢复覆盖插件列表后都必须调用，否则 `common.apiSource` /
 * `common.apiSourceBySource` 可能指向已经不存在的插件 → 全平台音源静默失效。
 */
const reconcileApiSourceSettings = (list: LX.UserApi.UserApiInfo[]) => {
  // 规则在 `./apiSourceReconcile`（纯函数，有 Node 单测），这里只负责落地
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
    // core/apiSource.ts 反过来 import 了本文件，顶层 import 会成环，这里用运行时 require
    const { setApiSource } = require('./apiSource') as typeof import('./apiSource')
    setApiSource(plan.nextApiSource)
  }
}

export const removeUserApi = async (ids: string[]) => {
  const removedIds = [...ids]
  const list = await removeUserApiFromStore(ids)
  for (const id of removedIds) destroyUserApi(id)
  // 先把新列表同步到 store，再校正音源（setApiSource 依赖 store 里的列表挑兜底插件）
  action.setUserApiList(list)
  reconcileApiSourceSettings(list)
  refreshUserApiRoutes()
  global.app_event.webdavSyncChanged('settings')
}

export const setUserApiAllowShowUpdateAlert = async (id: string, enable: boolean) => {
  await setUserApiAllowShowUpdateAlertFromStore(id, enable)
  action.setUserApiAllowShowUpdateAlert(id, enable)
}

export const setUserApiIgnoredUpdate = async (id: string, signature: string | null) => {
  await setUserApiIgnoredUpdateFromStore(id, signature)
  action.setUserApiIgnoredUpdate(id, signature || undefined)
  updateScriptInfo(id, { ignoredUpdateSignature: signature || undefined })
}

export const reorderUserApi = async (list: LX.UserApi.UserApiInfo[]) => {
  const persisted = await setUserApiListFromStore(list)
  action.setUserApiList(persisted)
  global.app_event.webdavSyncChanged('settings')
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

  // 列表与脚本放进同一次 multiSet：中途失败也不会留下「旧列表 + 已删脚本」的半截状态
  const saveTasks: Array<[string, unknown]> = [[storageDataPrefix.userApi, data.list]]
  for (const [id, script] of Object.entries(data.scripts ?? {})) {
    saveTasks.push([`${storageDataPrefix.userApi}${id}`, script])
  }
  await saveDataMultiple(saveTasks)
  /*
    ⚠️ 必须同步 `utils/data.ts` 里的 `userApis` 内存缓存（这里只刷缓存，列表已在上面落盘）。
    只写存储 + action.setUserApiList 会造成「存储/store 是新列表，data 层缓存还是旧列表」，
    之后删除插件时在旧缓存里找不到目标 id → 删不掉、还把旧列表当结果返回 →
    UI 列表与当前音源整体回退到恢复前的状态（2026-11-18 用户报的 bug）。
  */
  replaceUserApiListCache(data.list)
  destroyUserApi()
  action.setUserApiList(data.list)
  await Promise.allSettled(data.list.map((api) => setUserApi(api.id)))
  // 恢复来的设置里 apiSource 可能指向备份设备上有、本机并没有的插件 → 会全平台静默失效
  reconcileApiSourceSettings(data.list)
  global.app_event.webdavSyncChanged('settings')
}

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
