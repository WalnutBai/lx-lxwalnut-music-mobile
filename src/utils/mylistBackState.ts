// 全局桥接：NewListUI 的返回处理函数
// 解决 BackHandler LIFO 顺序被破坏导致 NewListUI 的 handler 被跳过的问题
let handler: (() => void) | null = null

export function setMylistBackHandler(h: (() => void) | null) {
  handler = h
  console.log(`[mylistBackState] handler ${h ? '已设置' : '已清除'}`)
}

export function getMylistBackHandler() {
  return handler
}
