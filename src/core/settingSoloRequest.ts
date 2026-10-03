/**
 * 设置「单节独占」跳转请求（2026-10-03，样式四「我的 → 插件管理」入口）。
 *
 * 跳转方（MyPage）先写入请求、再把 nav 页切到设置；设置页挂载后消费。
 * 不用 app_event 的原因：设置页此刻可能尚未挂载（主页 PagerView 里没显示过设置页），
 * 事件没人接会丢；模块级变量 + 挂载时消费是可靠且类型完备的传递方式。
 */
export type SettingSoloKey = 'sourceManage' | 'sourceTest'

let pending: SettingSoloKey | null = null

export const requestSettingSolo = (key: SettingSoloKey) => {
  pending = key
}

export const consumeSettingSolo = (): SettingSoloKey | null => {
  const key = pending
  pending = null
  return key
}
