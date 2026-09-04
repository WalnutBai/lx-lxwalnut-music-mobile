// 全局桥接：NewListUI 的返回处理函数
// 解决 BackHandler LIFO 顺序被破坏导致 NewListUI 的 handler 被跳过的问题
let handler: (() => void) | null = null
const listeners = new Set<(active: boolean) => void>()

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
