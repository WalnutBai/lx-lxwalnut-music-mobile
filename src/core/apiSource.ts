import musicSdk from '@/utils/musicSdk'
import { updateSetting } from './common'
import settingState from '@/store/setting/state'
import { state as userApiState } from '@/store/userApi'
import { refreshUserApiRoutes, setUserApi, destroyUserApi } from './userApi'
import { supportsMultiUserApi } from '@/utils/nativeModules/userApi'
import { toast } from '@/utils/tools'
import { PLATFORM_LABELS } from '@/config/platform'

const SOURCE_NAMES = PLATFORM_LABELS
const failedApiIds = new Set<string>()

const pickFallbackApiId = (failedId: string): string | undefined =>
  userApiState.list
    .map((api) => api.id)
    .find((id) => id !== failedId && /^user_api/.test(id) && !failedApiIds.has(id))

const releaseUnusedPreviousPlugin = (nextApiId: string) => {
  const previousApiId = settingState.setting['common.apiSource']
  if (previousApiId === nextApiId || !/^user_api/.test(previousApiId)) return
  const pinnedIds = new Set(Object.values(settingState.setting['common.apiSourceBySource'] ?? {}))
  if (supportsMultiUserApi && pinnedIds.has(previousApiId)) return
  destroyUserApi(previousApiId)
}

export const setApiSource = (apiId: string) => {
  if (global.lx.apiInitPromise[1]) {
    global.lx.apiInitPromise[0] = new Promise((resolve) => {
      global.lx.apiInitPromise[1] = false
      global.lx.apiInitPromise[2] = (result: boolean) => {
        global.lx.apiInitPromise[1] = true
        resolve(result)
      }
    })
  }
  releaseUnusedPreviousPlugin(apiId)
  if (/^user_api/.test(apiId)) {
    setUserApi(apiId, false)
      .then(() => {
        failedApiIds.clear()
        refreshUserApiRoutes()
        if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
      })
      .catch((err) => {
        console.log(err instanceof Error ? err.message : err)
        failedApiIds.add(apiId)
        const fallbackId = pickFallbackApiId(apiId)
        if (fallbackId) {
          console.warn(
            `[API] source_init_failed id=${apiId} action=fallback_to=${fallbackId}`
          )
          setApiSource(fallbackId)
          return
        }
        if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](false)
      })
  } else {
    global.lx.qualityList = musicSdk.supportQuality[apiId] ?? {}
    if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
  }

  if (apiId != settingState.setting['common.apiSource']) {
    updateSetting({ 'common.apiSource': apiId })
    if (/^user_api/.test(apiId) && settingState.setting['common.apiSourceMode'] === 'platform') {
      const pinnedSources = Object.entries(settingState.setting['common.apiSourceBySource'] ?? {})
        .filter(([, id]) => !!id)
        .map(([source]) => SOURCE_NAMES[source] ?? source)
      if (pinnedSources.length) {
        toast(
          `注意：${pinnedSources.join('、')} 平台已单独固定插件，本次切换对它们不生效（可在下方“插件模式”中调整）`
        )
      }
    }
    requestAnimationFrame(() => {
      global.state_event.apiSourceUpdated(apiId)
    })
  }
}
