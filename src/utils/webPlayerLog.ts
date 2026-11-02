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

export function drawerLog(tag: string, msg: string, data?: unknown): void {
  const prefix = `[侧边栏][${tag}]`
  if (data !== undefined) console.log(prefix, msg, safeStringify(data))
  else console.log(prefix, msg)
}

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
