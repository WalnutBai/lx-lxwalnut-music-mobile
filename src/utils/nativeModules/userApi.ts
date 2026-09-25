import { NativeEventEmitter, NativeModules } from 'react-native'
import { pluginLog } from '@/utils/log'

const { UserApiModule } = NativeModules

export const supportsMultiUserApi = typeof UserApiModule.destroyScript === 'function'
const loadScriptInfos = new Map<string, LX.UserApi.UserApiInfo>()
let latestLoadScriptId = ''

export const loadScript = (info: LX.UserApi.UserApiInfo & { script: string }) => {
  loadScriptInfos.set(info.id, info)
  latestLoadScriptId = info.id
  UserApiModule.loadScript({
    id: info.id,
    name: info.name,
    description: info.description,
    version: info.version ?? '',
    author: info.author ?? '',
    homepage: info.homepage ?? '',
    script: info.script,
  })
}
export const updateScriptInfo = (id: string, patch: Partial<LX.UserApi.UserApiInfo>): void => {
  const info = loadScriptInfos.get(id)
  if (info) Object.assign(info, patch)
}

export interface SendResponseParams {
  requestKey: string
  error: string | null
  response: {
    statusCode: number
    statusMessage: string
    headers: Record<string, string>
    body: unknown
  } | null
}

export interface SendActions {
  request: LX.UserApi.UserApiRequestParams
  response: SendResponseParams
}

export const sendAction = <T extends keyof SendActions>(
  apiId: string,
  action: T,
  data: SendActions[T]
): void => {
  UserApiModule.sendAction(action, JSON.stringify({ ...data, __apiId: apiId }))
}

export interface InitParams {
  status: boolean
  errorMessage: string
  info: LX.UserApi.UserApiInfo
}
export interface ResponseParams {
  status: boolean
  errorMessage?: string
  requestKey: string
  result: unknown
}
export interface UpdateInfoParams {
  name: string
  log: string
  updateUrl: string
}
export interface RequestParams {
  requestKey: string
  url: string
  options: {
    method: string
    data: unknown
    timeout: number
    headers: Record<string, string>
    binary: boolean
  }
}
export type CancelRequestParams = string

export interface Actions {
  init: InitParams
  request: RequestParams
  cancelRequest: CancelRequestParams
  response: ResponseParams
  showUpdateAlert: UpdateInfoParams
  log: string
}
export type ActionsEvent = {
  [K in keyof Actions]: { action: K; apiId: string; data: Actions[K] }
}[keyof Actions]

export const onScriptAction = (handler: (event: ActionsEvent) => void): (() => void) => {
  const eventEmitter = new NativeEventEmitter(UserApiModule)
  const eventListener = eventEmitter.addListener('api-action', (event) => {
    const apiId = String(event.apiId || latestLoadScriptId)
    // 插件日志：原生已限流（每秒 20 条）。data 是明文（非 JSON），不需要 parse；
    // 一律走 console.log（禁 console.error：react-native-exception-handler 会把
    // console.error 首参当异常回灌成假崩溃）。
    if (event.action === 'log') {
      const name = loadScriptInfos.get(apiId)?.name || apiId
      const logType = (event as { type?: string }).type
      const prefix = `[插件日志][${name}]${logType && logType !== 'log' ? `[${logType}]` : ''}`
      // 双通道：console 给 logcat/Metro 实时看；pluginLog 落盘进 App「查看日志」
      //（受设置里的总日志开关控制，密钥自动脱敏）。
      console.log(prefix, event.data)
      pluginLog(prefix, event.data)
      return
    }
    if (event.data) event.data = JSON.parse(event.data as string)
    const loadInfo = loadScriptInfos.get(apiId)
    if (event.action === 'init') {
      if (event.data.info) event.data.info = { ...loadInfo, ...event.data.info, id: apiId }
      else event.data.info = { ...loadInfo, id: apiId }
    } else if (event.action === 'showUpdateAlert' && loadInfo?.allowShowUpdateAlert === false) {
      return
    }
    handler({ ...event, apiId } as ActionsEvent)
  })
  return () => eventListener.remove()
}

export const destroyScript = (apiId: string) => {
  loadScriptInfos.delete(apiId)
  if (supportsMultiUserApi) UserApiModule.destroyScript(apiId)
  else UserApiModule.destroy()
}

export const destroy = () => {
  loadScriptInfos.clear()
  UserApiModule.destroy()
}
