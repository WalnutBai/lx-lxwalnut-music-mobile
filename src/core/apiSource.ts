// import { setUserApi as setUserApiAction } from '@renderer/utils/ipc'
import musicSdk from '@/utils/musicSdk'
// import apiSourceInfo from '@renderer/utils/musicSdk/api-source-info'
import { updateSetting } from './common'
import settingState from '@/store/setting/state'
import { refreshUserApiRoutes, setUserApi, destroyUserApi } from './userApi'
import { supportsMultiUserApi } from '@/utils/nativeModules/userApi'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { toast } from '@/utils/tools'

const SOURCE_NAMES: Record<string, string> = {
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ',
  wy: '网易',
  mg: '咪咕',
}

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
        refreshUserApiRoutes()
        if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
      })
      .catch((err) => {
        if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](false)
        console.log(err instanceof Error ? err.message : err)
        const api = apiSourceInfo.find((item) => !item.disabled)
        if (api && api.id !== settingState.setting['common.apiSource']) setApiSource(api.id)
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
