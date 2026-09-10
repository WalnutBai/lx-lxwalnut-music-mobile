// import { setUserApi as setUserApiAction } from '@renderer/utils/ipc'
import musicSdk from '@/utils/musicSdk'
// import apiSourceInfo from '@renderer/utils/musicSdk/api-source-info'
import { updateSetting } from './common'
import settingState from '@/store/setting/state'
import { refreshUserApiRoutes, setUserApi } from './userApi'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'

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
    requestAnimationFrame(() => {
      global.state_event.apiSourceUpdated(apiId)
    })
  }
}
