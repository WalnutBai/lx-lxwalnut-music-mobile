// 沉浸模式下「退出沉浸」按钮的自动隐藏计时与点按判定（纯逻辑，便于单测）。

export const IMMERSIVE_EXIT_HIDE_DELAY_MS = 3000

export interface AutoHideTimer {
  /** 有交互时调用：重新开始倒计时 */
  poke: () => void
  /** 停止倒计时（退出沉浸/卸载时调用） */
  clear: () => void
}

export const createAutoHideTimer = (delayMs: number, onHide: () => void): AutoHideTimer => {
  let handle: ReturnType<typeof setTimeout> | null = null
  const clear = () => {
    if (handle == null) return
    clearTimeout(handle)
    handle = null
  }
  const poke = () => {
    clear()
    handle = setTimeout(() => {
      handle = null
      onHide()
    }, delayMs)
  }
  return { poke, clear }
}

export interface TouchPoint {
  x: number
  y: number
  time: number
}

export const TAP_MAX_DISTANCE = 12
export const TAP_MAX_DURATION_MS = 350

/** 位移与时长都足够小才算单击，避免把滑动/翻页手势误判为唤出点按 */
export const isTapGesture = (
  start: TouchPoint,
  end: TouchPoint,
  maxDistance: number = TAP_MAX_DISTANCE,
  maxDurationMs: number = TAP_MAX_DURATION_MS
) => {
  const dx = end.x - start.x
  const dy = end.y - start.y
  return (
    Math.hypot(dx, dy) <= maxDistance && end.time - start.time <= maxDurationMs && end.time >= start.time
  )
}
