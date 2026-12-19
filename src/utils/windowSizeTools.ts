import { Dimensions, StatusBar } from 'react-native'
import { getWindowSize as getWindowSizeRaw } from './nativeModules/utils'

import commonAction from '@/store/common/action'
import { carLog } from './log'

export const HORIZONTAL_RATIO = 1.2

const SIZE_TOLERANCE = 8

export type SizeHandler = (size: { width: number; height: number }) => void
export const getWindowSize = async () => {
  return getWindowSizeRaw().then((size) => {
    const scale = Dimensions.get('window').scale
    size.width = size.width / scale
    size.height = size.height / scale
    return size
  })
}

export const windowSizeTools = {
  size: {
    width: 0,
    height: 0,
  },
  listeners: [] as SizeHandler[],
  getSize() {
    return this.size
  },
  onSizeChanged(handler: SizeHandler) {
    this.listeners.push(handler)

    return () => {
      this.listeners.splice(this.listeners.indexOf(handler), 1)
    }
  },
  async init() {
    Dimensions.addEventListener('change', ({ window, screen }) => {
      // 投屏 / 外接虚拟屏场景：screen 是手机物理屏(恒竖)，window 才是 APP
      // 实际所在的窗口(车机横屏)。横竖判定必须以 window 为准，否则车机
      // 投屏时物理屏方向不变，此监听永远 return，UI 卡在竖屏无侧边栏。
      const win = window && window.width && window.height ? window : screen
      if (!win.width || !win.height) return
      if (!this.size.width || !this.size.height) return
      const wasHorizontal = this.size.width / this.size.height > HORIZONTAL_RATIO
      const nowHorizontal = win.width / win.height > HORIZONTAL_RATIO
      if (wasHorizontal === nowHorizontal) return
      this.setWindowSize(win.width, win.height)
    })
    const screen = Dimensions.get('screen')
    const size = await getWindowSize()
    // log.info('win size', size)
    // 投屏基准选择：
    // 正常手机/平板 screen 与原生窗口尺寸接近，沿用 screen 保持既有布局基准；
    // CarLife+ 等投屏会改变 density，导致 RN 的 screen 被缩放（实测 screen
    // 427x256 而原生窗口 714x428），此时以原生窗口尺寸为准，否则 UI 会按
    // 缩水后的尺寸渲染，出现卡片数/侧栏错乱的“不适配”问题。
    // 阈值 25%：正常场景 screen 与原生窗口差 <20%，投屏缩放场景约 40%。
    const nativeMismatch =
      size.width > 0 &&
      size.height > 0 &&
      (Math.abs(screen.width - size.width) > size.width * 0.25 ||
        Math.abs(screen.height - size.height) > size.height * 0.25)
    if (nativeMismatch) {
      // 保持原生窗口的横竖方向与宽高比，但把最短边归一到手机基准，
      // 否则原生投屏窗口的最短边（如 428）比手机基准（如 360）大，
      // 字体/图标会按 (428/393)^0.45 被放大约 20%。
      // screen 已被 density 缩水（如 256）时不可信，回退到 360。
      const screenShort = Math.min(screen.width, screen.height)
      const baseShort = screenShort >= 300 ? screenShort : 360
      const nativeShort = Math.min(size.width, size.height)
      const k = nativeShort > 0 ? baseShort / nativeShort : 1
      this.size = {
        width: Math.round(size.width * k),
        height: Math.round(size.height * k),
      }
      carLog.info('init window size: screen mismatched native, use native normalized', {
        screen: `${Math.round(screen.width)}x${Math.round(screen.height)}`,
        native: `${Math.round(size.width)}x${Math.round(size.height)}`,
        normalized: `${this.size.width}x${this.size.height}`,
        baseShort,
        scale: Dimensions.get('window').scale,
      })
    } else if (screen.width && screen.height) {
      this.size = {
        width: Math.round(screen.width),
        height: Math.round(screen.height),
      }
    } else if (size.width) {
      this.size = size
    } else {
      const window = Dimensions.get('window')
      // log.info('Dimensions window size', window)
      this.size = {
        width: Math.round(window.width),
        height: Math.round(window.height) + (StatusBar.currentHeight ?? 0),
      }
    }
    return size
  },
  setWindowSize(width: number, height: number) {
    const next = {
      width: Math.round(width),
      height: Math.round(height),
    }
    const prevHorizontal = this.size.width / this.size.height > HORIZONTAL_RATIO
    const nextHorizontal = next.width / next.height > HORIZONTAL_RATIO
    /*
      Absorb sub-pixel layout churn: a caller that measures a container derived from
      this size reports it back a few pixels off, and re-publishing that difference
      re-lays-out every consumer, which measures again. Orientation changes still pass.
    */
    if (
      this.size.width > 0 &&
      this.size.height > 0 &&
      prevHorizontal === nextHorizontal &&
      Math.abs(next.width - this.size.width) < SIZE_TOLERANCE &&
      Math.abs(next.height - this.size.height) < SIZE_TOLERANCE
    ) {
      return
    }
    this.size = next
    if (prevHorizontal !== nextHorizontal) commonAction.resetFullscreenDetail()
    for (const handler of this.listeners) handler(this.size)
  },
}
