// 全局桥接：NewListUI 的返回处理函数
// 解决 BackHandler LIFO 顺序被破坏导致 NewListUI 的 handler 被跳过的问题
import commonState from '@/store/common/state'

let handler: (() => void) | null = null
const listeners = new Set<(active: boolean) => void>()

/*
  我的列表页当前是否是用户眼前那一页。

  ⚠️ 2026-09-27 新增：我的列表的页内详情（分类列表 / 自建歌单详情）会各自往 RN
  BackHandler 上注册一个 handler，而主页各 nav 页是 PagerView 常驻、不卸载的 ——
  用户在「我的列表」打开卡片后横向滑到「在线列表」，这些 handler 依然挂着，且注册
  时间比 Home 的兜底 handler 晚（LIFO：后注册的先执行），于是返回事件被我的列表链
  路抢先消费：人明明在在线列表，返回却关掉了我的列表里刚打开的卡片。
  所有我的列表链路的返回处理（BackHandler、右滑手势）都必须先过这个判定。
  v3 布局下「我的列表」与在线歌单共用一块区域，只有 navActiveId === 'nav_love'
  时才渲染 Mylist，所以这个判定对 v2 / v3 同时成立。
*/
export function isMylistPageActive() {
  return commonState.navActiveId === 'nav_love'
}

export function setMylistBackHandler(h: (() => void) | null) {
  handler = h
  for (const listener of listeners) listener(h !== null)
}

export function getMylistBackHandler() {
  return handler
}

export function subscribeMylistDetail(listener: (active: boolean) => void) {
  listeners.add(listener)
  listener(handler !== null)
  return () => listeners.delete(listener)
}
