// import { setUserApi as setUserApiAction } from '@renderer/utils/ipc'
import musicSdk from '@/utils/musicSdk'
// import apiSourceInfo from '@renderer/utils/musicSdk/api-source-info'
import { updateSetting } from './common'
import settingState from '@/store/setting/state'
import { refreshUserApiRoutes, setUserApi } from './userApi'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { toast } from '@/utils/tools'

const SOURCE_NAMES: Record<string, string> = {
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ',
  wy: '网易',
  mg: '咪咕',
  qs: '汽水',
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
  if (/^user_api/.test(apiId)) {
    // 启动/切换音源路径不等插件就绪（waitReady=false）：就绪由 init 事件驱动，失败只在 handleStateChange 提示。
    // 若在此等待，插件 init 失败或超时会让下面的 catch 把用户的音源设置改写回内置源。
    setUserApi(apiId, false)
      .then(() => {
        refreshUserApiRoutes()
        if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
      })
      .catch((err) => {
        if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](false)
        console.log(err)
        const api = apiSourceInfo.find((item) => !item.disabled)
        if (api && api.id !== settingState.setting['common.apiSource']) setApiSource(api.id)
      })
  } else {
    global.lx.qualityList = musicSdk.supportQuality[apiId] ?? {}
    if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
  }

  if (apiId != settingState.setting['common.apiSource']) {
    updateSetting({ 'common.apiSource': apiId })
    // 平台固定模式下，切换默认插件不影响已单独固定插件的平台——这是历史踩坑点，必须主动提示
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
