import apiSourceInfo from './api-source-info'
// import api_mobi_kw from './kw/api-mobi'
import settingState from '@/store/setting/state'
import bilibili from './bilibili'
import { getConfiguredUserApiId, resolveUserApiAdapter } from '@/core/userApi'
import qs from './qs'

const apiList = {
  // mobi_api_kw: api_mobi_kw,
}
const supportQuality = {}

for (const api of apiSourceInfo) {
  supportQuality[api.id] = api.supportQualitys
}

const getAPI = (source) => apiList[`${settingState.setting['common.apiSource']}_api_${source}`]

const apis = (source) => {
  if (source === 'bilibili') return bilibili
  if (source === 'qs') return qs
  const apiId = getConfiguredUserApiId(source)
  if (/^user_api/.test(apiId)) {
    // 平台固定插件不支持该平台时自动回退默认插件（详见 resolveUserApiAdapter 注释）
    const { id, adapter } = resolveUserApiAdapter(source)
    if (adapter) return adapter
    throw new Error(`Plugin ${id} does not support ${source}`)
  }
  const api = apiList[`${apiId}_api_${source}`]
  if (api) return api
  throw new Error('Api is not found')
}

export { apis, supportQuality }
