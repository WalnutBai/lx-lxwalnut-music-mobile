import { action, state } from '@/store/userApi'
import {
  addUserApi,
  getUserApiScript,
  removeUserApi as removeUserApiFromStore,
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

const ONLINE_SOURCES: LX.OnlineSource[] = ['kw', 'kg', 'tx', 'wy', 'mg', 'qs']

export const getConfiguredUserApiId = (source: LX.OnlineSource): string => {
  const setting = settingState.setting
  const globalId = setting['common.apiSource']
  if (setting['common.apiSourceMode'] !== 'platform') return globalId
  return setting['common.apiSourceBySource'][source] || globalId
}

/**
 * 解析某平台实际应使用的插件适配器。
 * 平台模式下若「单独固定的插件」没有提供该平台的适配器（插件过时/能力缺失），
 * 自动回退到默认插件——否则该平台会直接报 "Plugin xxx does not support xx" 而彻底不可用，
 * 且用户切换默认插件也无法自救（固定项不随默认插件变化）。
 */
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
        `[音源路由] 平台固定插件 ${pinned} 不支持 ${source}，已回退到默认插件 ${globalId}`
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

// 播放路径等待插件就绪的上限。冷启动正常插件 ~1s 内就绪，这里只在「插件卡住/始终不吐 init」时才真正等满，
// 8s 是「用户能忍的干等极限」，超了就交给失败策略（跨平台兜底），避免首播无限转圈。
const PLAY_READY_TIMEOUT = 8_000

// 等待某音源的用户插件适配器真正就绪（registerUserApiRuntime 之后 global.lx.apis[source] 才存在）。
// 用于播放/歌词/封面等请求前的门控，避免 2026-09-10「插件初始化改为发起即返回（waitReady=false）」引入的
// 冷启动竞态：首播若早于插件 init 事件发起请求，会拿到未就绪的链路而失败、进而被失败策略误切平台。
// 此前 setUserApi 会 await 就绪（apiInitPromise[0] 在 init 后才解开），8/19 前无此问题。
// 就绪等待直接复用 waitUntilReady（同一套 readyWaiters + 超时兜底），不再另造一套等待机制。
// 返回 false 表示「确实等了但始终没就绪」，由调用方走失败策略；不会无限挂起，也不改写用户音源设置。
export const waitUserApiSourceReady = async (
  source: LX.OnlineSource,
  timeoutMs = PLAY_READY_TIMEOUT
): Promise<boolean> => {
  // bilibili/汽水走内置模块，无需等用户插件
  if (source === 'bilibili' || source === 'qs') return true
  // 该平台走的是内置源（全局默认与平台固定都不是用户插件）→ 无需等待
  if (!/^user_api/.test(getConfiguredUserApiId(source))) return true
  // 该平台最终要用的适配器已挂上（resolveUserApiAdapter 内部已处理「固定插件缺失回退默认插件」）
  // → 直接放行，零等待（绝大多数情况走这条）
  const resolved = resolveUserApiAdapter(source)
  if (resolved.adapter) return true
  // 目标插件根本没安装（配置残留/插件已被删）→ 永远等不到，直接放行交给失败策略，避免白等一个超时
  if (!state.list.some((api) => api.id === resolved.id)) return true
  try {
    // 只有「适配器确实还没挂上」才会走到这里，正常启动几乎不会触发；打印出来便于确认门控是否真的在等
    console.log(`[播放门控] ${source} 用户插件尚未就绪，开始等待（上限 ${timeoutMs}ms，插件: ${resolved.id}）`)
    const waitStartAt = Date.now()
    await waitUntilReady(resolved.id, timeoutMs)
    console.log(`[播放门控] ${source} 插件已就绪，实际等待 ${Date.now() - waitStartAt}ms 后继续`)
    return true
  } catch {
    // 插件 init 失败（rejectUserApiRuntime）或超时兜底 → 交给失败策略
    console.log(`[播放门控] ${source} 插件等待失败（初始化失败或超时），交给失败策略`)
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

// 等待插件就绪的兜底时长：即使插件始终不返回 init 事件，也要让调用方（导入插件、备份恢复等）能拿到结果，
// 避免无限期挂起。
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
      // 允许后续重新加载，不要永久卡在 loading 状态
      loadingIds.delete(apiId)
      reject(new Error('plugin initialization timeout'))
    }, timeoutMs)
  })
  return Promise.race([ready, timeout])
}

// waitReady=false 用于启动路径：发起加载后立即返回，不等插件就绪。
// 插件就绪由 init 事件驱动（registerUserApiRuntime -> refreshUserApiRoutes），失败也只在 handleStateChange 里提示，
// 不会让调用方（setApiSource）走进 catch 分支把用户的音源设置改写回内置源。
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

  const saveTasks: Array<[string, unknown]> = [[storageDataPrefix.userApi, data.list]]
  for (const [id, script] of Object.entries(data.scripts ?? {})) {
    saveTasks.push([`${storageDataPrefix.userApi}${id}`, script])
  }
  await saveDataMultiple(saveTasks)
  destroyUserApi()
  action.setUserApiList(data.list)
  await Promise.allSettled(data.list.map((api) => setUserApi(api.id)))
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
