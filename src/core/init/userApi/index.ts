import { Alert } from 'react-native'
import {
  type InitParams,
  onScriptAction,
  sendAction,
  supportsMultiUserApi,
  type ResponseParams,
  type UpdateInfoParams,
  type RequestParams,
} from '@/utils/nativeModules/userApi'
import {
  log,
  registerUserApiRuntime,
  rejectUserApiRuntime,
  setUserApi,
  setUserApiIgnoredUpdate,
  setUserApiList,
  setUserApiStatus,
  type UserApiAdapter,
  type UserApiRuntimeApis,
} from '@/core/userApi'
import { state as userApiState } from '@/store/userApi'
import BackgroundTimer from 'react-native-background-timer'
import { fetchData } from './request'
import { getUserApiList } from '@/utils/data'
import { openUrl, tipDialog } from '@/utils/tools'
import settingState from '@/store/setting/state'
import { diagLog } from '@/utils/jankMonitor'

const getUpdateAlertSignature = (apiId: string, update: UpdateInfoParams) =>
  `${apiId}\n${update.name || ''}\n${update.log || ''}\n${update.updateUrl || ''}`

// 插件运行时请求的唯一 key 生成器（getMusicUrl/getLyric/getPic 适配器与请求映射表都靠它配对）
const requestId = () => `request__${Math.random().toString().substring(2)}`

const showUpdateAlert = (apiId: string, { name, log: updateLog, updateUrl }: UpdateInfoParams) => {
  if (!name && !updateLog) return
  const message =
    `${global.i18n.t('user_api_update_alert', { name: name || apiId })}\n${updateLog || ''}`.trim()
  if (!message) return
  const signature = getUpdateAlertSignature(apiId, { name, log: updateLog, updateUrl })
  if (userApiState.list.find((api) => api.id === apiId)?.ignoredUpdateSignature === signature)
    return
  const buttons = [
    { text: global.i18n.t('close') },
    {
      text: global.i18n.t('version_btn_ignore'),
      onPress: () => void setUserApiIgnoredUpdate(apiId, signature),
    },
  ]
  if (updateUrl) {
    buttons.push({
      text: global.i18n.t('user_api_update_alert_open_url'),
      onPress: () => setTimeout(() => void openUrl(updateUrl), 300),
    })
  }
  Alert.alert('', message, buttons)
}

export default async (setting: LX.AppSetting) => {
  const userApiRequestMap = new Map<
    string,
    {
      resolve: (value: ResponseParams['result']) => void
      reject: (error: Error) => void
      timeout: number
    }
  >()
  const scriptRequestMap = new Map<string, { abort: () => void }>()

  const cancelRequest = (requestKey: string) => {
    const target = scriptRequestMap.get(requestKey)
    if (!target) return
    scriptRequestMap.delete(requestKey)
    target.abort()
  }

  const sendScriptRequest = (
    apiId: string,
    requestKey: string,
    url: string,
    options: RequestParams['options']
  ) => {
    const request = fetchData(url, options)
    diagLog('URLCHAIN', 'plugin http start', requestKey, url.slice(0, 60))
    request.request
      .then(
        (response: {
          headers: Record<string, string>
          body: unknown
          statusCode: number
          statusMessage: string
          url: string
          ok: boolean
        }) => {
          diagLog('URLCHAIN', 'plugin http done', requestKey, response.statusCode)
          return sendAction(apiId, 'response', { error: null, requestKey, response })
        }
      )
      .catch((error: Error) => {
        diagLog('URLCHAIN', 'plugin http failed', requestKey, error.message)
        return sendAction(apiId, 'response', { error: error.message, requestKey, response: null })
      })
      .finally(() => scriptRequestMap.delete(requestKey))
    scriptRequestMap.set(requestKey, { abort: request.abort })
  }

  const sendUserApiRequest = (
    apiId: string,
    data: LX.UserApi.UserApiRequestParams
  ): Promise<ResponseParams['result']> => {
    return new Promise<ResponseParams['result']>((resolve, reject) => {
      userApiRequestMap.set(data.requestKey, {
        resolve,
        reject,
        timeout: BackgroundTimer.setTimeout(() => {
          const target = userApiRequestMap.get(data.requestKey)
          if (!target) return
          userApiRequestMap.delete(data.requestKey)
          target.reject(new Error('request timeout'))
        }, 20_000),
      })
      sendAction(apiId, 'request', data)
      diagLog('URLCHAIN', 'plugin req sent', apiId, data.data.action, data.requestKey)
    })
  }

  const handleUserApiResponse = ({ status, result, requestKey, errorMessage }: ResponseParams) => {
    diagLog('URLCHAIN', 'plugin resp got', requestKey, status)
    const target = userApiRequestMap.get(requestKey)
    if (!target) return
    userApiRequestMap.delete(requestKey)
    BackgroundTimer.clearTimeout(target.timeout)
    if (status) target.resolve(result)
    else target.reject(new Error(errorMessage ?? 'failed'))
  }

  const createAdapter = (
    apiId: string,
    source: LX.Source,
    actions: LX.UserApi.UserApiSourceInfoActions[]
  ): UserApiAdapter => {
    const adapter: UserApiAdapter = {}
    if (actions.includes('musicUrl')) {
      adapter.getMusicUrl = (songInfo, quality) => {
        const requestKey = requestId()
        return {
          canceleFn() {},
          promise: sendUserApiRequest(apiId, {
            requestKey,
            data: { source, action: 'musicUrl', info: { type: quality, musicInfo: songInfo } },
          }).then((response: unknown) => {
            if (!response || typeof response !== 'object' || !('data' in response)) {
              throw new Error('invalid plugin response')
            }
            const data = response.data
            if (
              !data ||
              typeof data !== 'object' ||
              !('url' in data) ||
              typeof data.url !== 'string'
            ) {
              throw new Error('invalid plugin URL response')
            }
            const extra =
              'extra' in data && data.extra && typeof data.extra === 'object' ? data.extra : null
            const qualityValue = extra && 'quality' in extra ? extra.quality : undefined
            const declared =
              typeof qualityValue === 'object' && qualityValue && 'type' in qualityValue
                ? qualityValue.type
                : qualityValue
            return {
              type: (typeof declared === 'string' ? declared : quality) as LX.Quality,
              url: data.url,
              isQualityFallback: typeof declared !== 'string',
            }
          }),
        }
      }
    }
    if (actions.includes('lyric')) {
      adapter.getLyric = (songInfo) => {
        const requestKey = requestId()
        return {
          canceleFn() {},
          promise: sendUserApiRequest(apiId, {
            requestKey,
            data: { source, action: 'lyric', info: { musicInfo: songInfo } },
          }).then((response: unknown) => {
            if (!response || typeof response !== 'object' || !('data' in response)) {
              throw new Error('invalid plugin lyric response')
            }
            return response.data
          }),
        }
      }
    }
    if (actions.includes('pic')) {
      adapter.getPic = (songInfo) => {
        const requestKey = requestId()
        return {
          canceleFn() {},
          promise: sendUserApiRequest(apiId, {
            requestKey,
            data: { source, action: 'pic', info: { musicInfo: songInfo } },
          }).then((response: unknown) => {
            if (!response || typeof response !== 'object' || !('data' in response)) {
              throw new Error('invalid plugin picture response')
            }
            return response.data
          }),
        }
      }
    }
    return adapter
  }

  const handleStateChange = (apiId: string, { status, errorMessage, info }: InitParams) => {
    if (apiId === settingState.setting['common.apiSource']) setUserApiStatus(status, errorMessage)
    if (!status || !info?.sources) {
      rejectUserApiRuntime(apiId, new Error(errorMessage || 'plugin initialization failed'))
      if (errorMessage && apiId === settingState.setting['common.apiSource']) {
        void tipDialog({
          message: `${global.i18n.t('user_api__init_failed_alert', { name: info?.name || apiId })}\n${errorMessage}`,
          btnText: global.i18n.t('ok'),
        })
      }
      if (apiId !== settingState.setting['common.apiSource']) {
        // 平台单独固定的插件：界面状态只反映默认插件，失败会被静默回退到默认插件（resolveUserApiAdapter），
        // 这里补一条日志，便于排查「某平台为什么没用我固定的插件」。
        log.warn(
          `ACCOUNT user_api_init_failed name=${info?.name || apiId} reason=unknown action=fallback_to_default`,
          errorMessage
        )
      }
      return
    }

    const apis: UserApiRuntimeApis = {}
    const qualityList: LX.QualityList = {}
    for (const [source, sourceInfo] of Object.entries(info.sources)) {
      if (sourceInfo.type !== 'music') continue
      apis[source as LX.Source] = createAdapter(apiId, source as LX.Source, sourceInfo.actions)
      qualityList[source as LX.Source] = sourceInfo.qualitys
    }
    registerUserApiRuntime(apiId, apis, qualityList)
    global.state_event.apiSourceUpdated(apiId)
  }

  onScriptAction((event) => {
    switch (event.action) {
      case 'init':
        handleStateChange(event.apiId, event.data)
        break
      case 'response':
        handleUserApiResponse(event.data)
        break
      case 'request':
        sendScriptRequest(event.apiId, event.data.requestKey, event.data.url, event.data.options)
        break
      case 'cancelRequest':
        cancelRequest(event.data)
        break
      case 'showUpdateAlert':
        void showUpdateAlert(event.apiId, event.data)
        break
      case 'log':
        break
    }
  })

  const list = await getUserApiList()
  setUserApiList(list)
  const configuredApiIds = new Set<string>([setting['common.apiSource']])
  if (setting['common.apiSourceMode'] === 'platform') {
    if (supportsMultiUserApi) {
      for (const apiId of Object.values(setting['common.apiSourceBySource'])) {
        if (apiId) configuredApiIds.add(apiId)
      }
    } else {
      // 多插件并存依赖原生支持多脚本（destroyScript）。老原生模块只有一个脚本槽位，
      // 事件不带 apiId 时会按「最后加载的插件」归属 → 多插件必然串台（A 的请求算到 B 头上）。
      // 此时降级为单插件模式：只加载默认插件；平台固定项由 resolveUserApiAdapter 自动回退到默认插件，
      // 功能不受影响，只是「平台单独固定插件」这项能力被忽略。
      log.warn('ACCOUNT user_api_downgraded reason=unsupported fallback=single_plugin_mode')
    }
  }
  const pluginsToLoad = list.filter((api) => configuredApiIds.has(api.id))
  // 只发起加载，不等待初始化（第二参 waitReady=false）：插件就绪由 init 事件驱动，
  // registerUserApiRuntime -> refreshUserApiRoutes 自动生效。
  // 此处一旦 await，插件不返回 init 事件就会永久挂起 init()，导致 pushHomeScreen 永不执行、界面白屏。
  void Promise.allSettled(pluginsToLoad.map((api) => setUserApi(api.id, false)))
}
