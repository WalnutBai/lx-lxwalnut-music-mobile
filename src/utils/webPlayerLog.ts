// 轻量日志通道：console.log 直出，手机 logcat 与电脑 Chrome DevTools 远程调试均可见
//   [Web播放器] Web 播放器交互、播放状态与渲染状态
//   [侧边栏] 侧边栏抽屉打开/关闭性能取证，仅输出日志，不打印堆栈与大对象
//   [模糊层] 真高斯模糊层登记与日志
function safeStringify(v: unknown): string {
  if (v === undefined) return ''
  if (typeof v === 'string') return v
  try {
    return JSON.stringify(v)
  } catch {
    try {
      return String(v)
    } catch {
      return '[unserializable]'
    }
  }
}

export function webPlayerLog(tag: string, msg: string, data?: unknown): void {
  const prefix = `[Web播放器][${tag}]`
  if (data !== undefined) console.log(prefix, msg, safeStringify(data))
  else console.log(prefix, msg)
}

// ── 侧边栏抽屉日志通道（与 Web 播放器互相独立）──
export function drawerLog(tag: string, msg: string, data?: unknown): void {
  const prefix = `[侧边栏][${tag}]`
  if (data !== undefined) console.log(prefix, msg, safeStringify(data))
  else console.log(prefix, msg)
}

// ── 真高斯模糊层登记 + 日志通道 ──
// 为什么要登记：`BlurBackdropView` 的模糊**不是一次性结果** —— 原生在每次 `dispatchDraw`
// 里重新执行一遍（API 31+ 走 RenderEffect、低版本走 RenderScript 位图卷积，见
// `android/app/src/main/java/com/lxwalnut/music/mobile/blur/BlurBackdropViewManager.java`）。
// 所以「屏幕上存在几层真高斯」直接决定了上层平移动画（侧边栏抽屉）单帧要付多少代价。
// 侧边栏打开日志会带上这份清单：关掉设置开关 ≠ 那一层真的下线，只能靠它确认。
const activeGaussianLayers = new Map<string, { blur: number }>()

export const registerGaussianLayer = (instanceId: string, blur: number): void => {
  activeGaussianLayers.set(instanceId, { blur })
}

export const unregisterGaussianLayer = (instanceId: string): void => {
  activeGaussianLayers.delete(instanceId)
}

export const getActiveGaussianLayers = (): string[] =>
  Array.from(activeGaussianLayers.entries()).map(([id, v]) => `${id}(blur=${v.blur})`)

export function blurLog(tag: string, msg: string, data?: unknown): void {
  const prefix = `[模糊层][${tag}]`
  if (data !== undefined) console.log(prefix, msg, safeStringify(data))
  else console.log(prefix, msg)
}
