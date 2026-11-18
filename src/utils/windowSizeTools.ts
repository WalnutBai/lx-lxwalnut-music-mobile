import { Dimensions, StatusBar } from 'react-native'
import { getWindowSize as getWindowSizeRaw } from './nativeModules/utils'

import commonAction from '@/store/common/action'
import { oscLog, oscLogSize } from './debugOscillation'

export const HORIZONTAL_RATIO = 1.2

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
    Dimensions.addEventListener('change', ({ screen, window }) => {
      if (!screen.width || !screen.height) return
      if (!this.size.width || !this.size.height) return
      const wasHorizontal = this.size.width / this.size.height > HORIZONTAL_RATIO
      const nowHorizontal = screen.width / screen.height > HORIZONTAL_RATIO
      oscLog('dimensions-change', {
        screenW: Math.round(screen.width),
        screenH: Math.round(screen.height),
        windowW: window ? Math.round(window.width) : -1,
        windowH: window ? Math.round(window.height) : -1,
        wasHorizontal,
        nowHorizontal,
        storedW: this.size.width,
        storedH: this.size.height,
        flipped: wasHorizontal !== nowHorizontal,
      })
      if (wasHorizontal === nowHorizontal) return
      this.setWindowSize(screen.width, screen.height)
    })
    const screen = Dimensions.get('screen')
    const size = await getWindowSize()
    // log.info('win size', size)
    if (screen.width && screen.height) {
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
    // console.log('init windowSizeTools')
    return size
  },
  setWindowSize(width: number, height: number) {
    const next = {
      width: Math.round(width),
      height: Math.round(height),
    }
    const prevHorizontal = this.size.width / this.size.height > HORIZONTAL_RATIO
    const nextHorizontal = next.width / next.height > HORIZONTAL_RATIO
    oscLogSize('set-window-size', next.width, next.height, {
      prevW: this.size.width,
      prevH: this.size.height,
      prevHorizontal,
      nextHorizontal,
      flip: prevHorizontal !== nextHorizontal,
    })
    this.size = next
    if (prevHorizontal !== nextHorizontal) commonAction.resetFullscreenDetail()
    for (const handler of this.listeners) handler(this.size)
  },
}
