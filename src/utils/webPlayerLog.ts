// 轻量双端日志通道：console.log —— 手机 logcat 与电脑 Chrome DevTools（远程调试）均可见
//   通道一：Web 播放器（额外提供内存缓冲 + 订阅，供调试面板「Web播放器日志」选项展示）
//   通道二：侧边栏抽屉（打开/关闭性能取证，仅输出到 logcat / DevTools）
import Clipboard from '@react-native-clipboard/clipboard'

export interface WebPlayerLogEntry {
  t: number
  tag: string
  msg: string
  data?: unknown
}

const MAX_ENTRIES = 1000
const logs: WebPlayerLogEntry[] = []
const listeners = new Set<() => void>()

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
  const entry: WebPlayerLogEntry = { t: Date.now(), tag, msg }
  if (data !== undefined) entry.data = data
  logs.push(entry)
  if (logs.length > MAX_ENTRIES) logs.splice(0, logs.length - MAX_ENTRIES)
  const prefix = `[Web播放器][${tag}]`
  if (data !== undefined) console.log(prefix, msg, safeStringify(data))
  else console.log(prefix, msg)
  listeners.forEach((l) => {
    try {
      l()
    } catch {}
  })
}

// ── 侧边栏抽屉日志通道（与 Web 播放器互相独立，仅输出日志，不入缓冲区）──
// 用途：取证「打开/关闭侧边栏掉帧」。不打印堆栈、不整份 JSON，避免日志自身拖慢打开过程。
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

export function getWebPlayerLogs(): WebPlayerLogEntry[] {
  return logs.slice()
}

export function clearWebPlayerLogs(): void {
  logs.length = 0
  listeners.forEach((l) => {
    try {
      l()
    } catch {}
  })
}

export function subscribeWebPlayerLogs(cb: () => void): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export async function copyWebPlayerLogs(): Promise<boolean> {
  const lines = logs.map((e) => {
    const d = new Date(e.t)
    const time =
      d.toLocaleTimeString('zh-CN', { hour12: false }) +
      '.' +
      String(e.t % 1000).padStart(3, '0')
    const extra = e.data !== undefined ? ' ' + safeStringify(e.data) : ''
    return `${time} [${e.tag}] ${e.msg}${extra}`
  })
  try {
    await Clipboard.setString(lines.join('\n'))
    return true
  } catch {
    return false
  }
}

export function formatWebPlayerLogs(): string {
  return getWebPlayerLogs()
    .map((e) => {
      const d = new Date(e.t)
      const time =
        d.toLocaleTimeString('zh-CN', { hour12: false }) +
        '.' +
        String(e.t % 1000).padStart(3, '0')
      const extra = e.data !== undefined ? ' ' + safeStringify(e.data) : ''
      return `${time} [${e.tag}] ${e.msg}${extra}`
    })
    .join('\n')
}
