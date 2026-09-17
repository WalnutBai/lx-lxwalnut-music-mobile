import { Dimensions, StatusBar } from 'react-native'
import { getWindowSize as getWindowSizeRaw } from './nativeModules/utils'
import commonState from '@/store/common/state'
import commonAction from '@/store/common/action'
// import { log } from './log'

// 与 utils/tools.ts 的 isHorizontalMode 保持同一阈值（宽高比 > 1.2 视为横屏）
const HORIZONTAL_RATIO = 1.2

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
    // Dimensions.addEventListener('change', () => {
    //   void getWindowSize().then((size) => {
    //     if (!size.width) return
    //     const scale = Dimensions.get('screen').scale
    //     size.width = Math.round(size.width / scale)
    //     size.height = Math.round(size.height / scale) + (StatusBar.currentHeight ?? 0)
    //     this.size = size
    //     for (const handler of this.listeners) handler(size)
    //   })
    // })
    const size = await getWindowSize()
    // log.info('win size', size)
    if (size.width) {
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
    console.log('[RotTrace] windowSizeTools.setWindowSize', {
      from: `${this.size.width}x${this.size.height}`,
      to: `${next.width}x${next.height}`,
      isHorizontalMode: next.width / next.height > HORIZONTAL_RATIO,
    })
    // ⚠️ 方向翻转时，必须在这里（通知监听者触发换树渲染之前）先清掉「整屏覆盖」登记：
    // Home 外壳按方向二选一渲染，一翻就整树换树、旧树里的歌单详情覆盖层随之卸载；
    // 而新树在 render 阶段就会读走旧计数（那时旧树的卸载清理还没执行），
    // 且新树的事件订阅要等 effect 才建立 → 那一次释放事件它永远收不到 →
    // 表现就是「横屏歌单转竖屏后首页顶栏再也不显示」。
    // ⚠️ 只认「方向翻转」这一个条件：纯尺寸变化（分屏 / 键盘弹起）时覆盖层仍然活着，标记必须保留。
    const prevHorizontal = this.size.width / this.size.height > HORIZONTAL_RATIO
    const nextHorizontal = next.width / next.height > HORIZONTAL_RATIO
    this.size = next
    if (prevHorizontal !== nextHorizontal) commonAction.resetFullscreenDetail()
    for (const handler of this.listeners) handler(this.size)
  },
}
