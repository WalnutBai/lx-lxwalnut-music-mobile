import settingState from '@/store/setting/state'

export const isQishuiEnabled = () => settingState.setting['debug.enableQishui'] !== false

export const assertQishuiEnabled = (source: string) => {
  if (source === 'qs' && !isQishuiEnabled()) throw new Error('汽水音乐功能已在调试面板中关闭')
}
