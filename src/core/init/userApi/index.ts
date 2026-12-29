import { onAppLaunched } from '@/navigation/regLaunchedEvent'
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
  refreshUserApiRoutes,
  registerUserApiRuntime,
  rejectUserApiRuntime,
  setUserApi,
  setUserApiIgnoredUpdate,
  setUserApiList,
  setUserApiStatus,
  updateUserApiSourceUrl,
  updateUserApisFromUrls,
  type UserApiAdapter,
  type UserApiRuntimeApis,
  type UserApiSource,
} from '@/core/userApi'
import { state as userApiState } from '@/store/userApi'
import BackgroundTimer from 'react-native-background-timer'
import { fetchData } from './request'
import { getUserApiList } from '@/utils/data'
import { pluginLog } from '@/utils/log'
import { openUrl, tipDialog, toast } from '@/utils/tools'
import settingState from '@/store/setting/state'
import { extractQmcMeta } from '@/core/qmc'
import { extractQsCencMeta, resolveQsCencUrl } from '@/core/qmc/qsCenc'

const getUpdateAlertSignature = (apiId: string, update: UpdateInfoParams) =>
  `${apiId}\n${update.name || ''}\n${update.log || ''}\n${update.updateUrl || ''}`

const requestId = () => `request__${Math.random().toString().substring(2)}`

const showUpdateAlert = (apiId: string, { name, log: updateLog, updateUrl }: UpdateInfoParams) => {
  // Plugins that were installed without a recorded source url expose their new
  // version url here; store it so later single / startup updates can reuse it.
  if (updateUrl && !userApiState.list.find((api) => api.id === apiId)?.sourceUrl) {
    void updateUserApiSourceUrl(apiId, updateUrl).catch(() => {})
  }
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
    {
      text: global.i18n.t('user_api_btn_auto_update'),
      onPress: () => {
        void (async () => {
          try {
            const api = userApiState.list.find((item) => item.id === apiId)
            if (!api?.sourceUrl && updateUrl) await updateUserApiSourceUrl(apiId, updateUrl)
            const { results } = await updateUserApisFromUrls([apiId])
            const result = results[0]
            if (!result) return
            if (result.status === 'updated') {
              toast(global.i18n.t('user_api_update_done', { name: result.name }))
            } else if (result.status === 'unchanged') {
              toast(global.i18n.t('user_api_update_unchanged'))
            } else if (result.status === 'failed') {
              toast(`${global.i18n.t('user_api_update_failed')}: ${result.message ?? ''}`)
              if (updateUrl) setTimeout(() => void openUrl(updateUrl), 300)
            } else {
              toast(global.i18n.t('user_api_update_no_url'))
            }
          } catch (error) {
            toast(
              `${global.i18n.t('user_api_update_failed')}: ${
                error instanceof Error ? error.message : String(error)
              }`
            )
            if (updateUrl) setTimeout(() => void openUrl(updateUrl), 300)
          }
        })()
      },
    },
  ]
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
          return sendAction(apiId, 'response', { error: null, requestKey, response })
        }
      )
      .catch((error: Error) => {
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
    })
  }

  const handleUserApiResponse = ({ status, result, requestKey, errorMessage }: ResponseParams) => {
    const target = userApiRequestMap.get(requestKey)
    if (!target) return
    userApiRequestMap.delete(requestKey)
    BackgroundTimer.clearTimeout(target.timeout)
    if (status) target.resolve(result)
    else target.reject(new Error(errorMessage ?? 'failed'))
  }

  const createAdapter = (
    apiId: string,
    source: UserApiSource,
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
          }).then(async (response: unknown) => {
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
            const qmcMeta = extractQmcMeta(response) ?? extractQmcMeta(data)

            // Apple Music（am）：插件返回 HLS 地址 + keyEndpoint/codec 等解密元数据，
            // 这里原样透传给播放层（后续由内置 AM 解密模块消费）。
            const dataRecord = data as Record<string, unknown>
            const amMeta =
              source === 'am' &&
              (typeof dataRecord.keyEndpoint === 'string' ||
                typeof dataRecord.codec === 'string' ||
                typeof dataRecord.kind === 'string' ||
                typeof dataRecord.adamId === 'string')
                ? {
                    keyEndpoint:
                      typeof dataRecord.keyEndpoint === 'string'
                        ? dataRecord.keyEndpoint
                        : undefined,
                    codec: typeof dataRecord.codec === 'string' ? dataRecord.codec : undefined,
                    kind: typeof dataRecord.kind === 'string' ? dataRecord.kind : undefined,
                    adamId: typeof dataRecord.adamId === 'string' ? dataRecord.adamId : undefined,
                  }
                : undefined

            // 汽水 CENC 加密档（hi_res/spatial）：插件返回 {url, spade_a, format, kid}。
            // url 是密文 VOD 直链，直接播放会 Error decoding，必须先本地解密。
            const cencMeta = extractQsCencMeta(data) ?? extractQsCencMeta(response)
            let playableUrl = data.url
            if (cencMeta) {
              log.warn(
                '[QS][cenc] 检测到加密档 source=' +
                  source +
                  ' quality=' +
                  quality +
                  ' spade_a_len=' +
                  cencMeta.spade_a.length
              )
              try {
                playableUrl = await resolveQsCencUrl(data.url, cencMeta)
                log.warn('[QS][cenc] 加密档已解密 source=' + source + ' quality=' + quality)
              } catch (err: any) {
                log.warn(
                  '[QS][cenc] 加密档解密失败 source=' +
                    source +
                    ' quality=' +
                    quality +
                    ' reason=' +
                    (err?.message || 'unknown')
                )
                throw err
              }
            }

            return {
              type: (typeof declared === 'string' ? declared : quality) as LX.Quality,
              url: playableUrl,
              isQualityFallback: typeof declared !== 'string',
              ekey: qmcMeta?.ekey,
              format: qmcMeta?.format || cencMeta?.format || undefined,
              ...(amMeta ? { amMeta } : {}),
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
    if (actions.includes('search')) {
      adapter.search = (params) => {
        const requestKey = requestId()
        return {
          promise: sendUserApiRequest(apiId, {
            requestKey,
            data: { source, action: 'search', info: params },
          }).then((response: unknown) => {
            if (!response || typeof response !== 'object' || !('data' in response)) {
              throw new Error('invalid plugin search response')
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
        onAppLaunched(() => {
          void tipDialog({
            message: `${global.i18n.t('user_api__init_failed_alert', { name: info?.name || apiId })}\n${errorMessage}`,
            btnText: global.i18n.t('ok'),
          })
        })
      }
      if (apiId !== settingState.setting['common.apiSource']) {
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
      apis[source as UserApiSource] = createAdapter(
        apiId,
        source as UserApiSource,
        sourceInfo.actions
      )
      qualityList[source as keyof LX.QualityList] = sourceInfo.qualitys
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
        onAppLaunched(() => showUpdateAlert(event.apiId, event.data))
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
      log.warn('ACCOUNT user_api_downgraded reason=unsupported fallback=single_plugin_mode')
    }
  }
  const pluginsToLoad = list.filter((api) => configuredApiIds.has(api.id))
  // 即使没有加载任何插件，也要建立 qualityList（内置 AM 需要靠它出现在音源列表中）。
  refreshUserApiRoutes()
  void Promise.allSettled(pluginsToLoad.map((api) => setUserApi(api.id, false)))
  // Silent batch update for plugins that opted in and have a recorded source url.
  // Runs after the initial load so replacing a script never races with startup.
  // Failures stay silent so a single bad plugin never blocks startup.
  const autoIds = list.filter((api) => api.autoUpdate && api.sourceUrl).map((api) => api.id)
  void Promise.allSettled(pluginsToLoad.map((api) => setUserApi(api.id, false))).then(() => {
    if (!autoIds.length) return
    return updateUserApisFromUrls(autoIds)
      .then(({ summary }) => {
        if (summary.updated > 0)
          pluginLog(`user_api auto update status: ${summary.updated} updated`)
      })
      .catch(() => {})
  })
}
