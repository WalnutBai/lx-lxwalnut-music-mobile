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
    /*
      ⚠️ 初始尺寸的语义必须与 SizeView 一致，这是「冷启动跳一下」家族的直接来源：
      - 原生 getWindowSize()（UtilsModule）取的是 getWindowVisibleDisplayFrame，
        语义为「当前应用可用区域」，**已扣除底部导航栏**（本机 792dp）；
      - SizeView 写入的是 PageContent 的真实布局尺寸，应用是 edge-to-edge 的，
        它铺满整屏、含导航栏区域（本机 834.46dp）。
      两者恰好差一个底部导航栏（本机 42.46dp = 138px），冷启动 SizeView 一测量就必然
      改写一次全局尺寸 ⇒ 所有 useWindowSize 消费者整树重排（侧边栏、背景、列表、
      渐变蒙版一起跳），并顺带触发 pixelRatio.recalc()。

      所以初值必须直接采用与 SizeView 相同的「整屏布局」语义：
      Dimensions.get('screen') 来自 display.getRealMetrics()（含系统装饰的真实物理屏），
      与 SizeView 测得的布局尺寸逐位一致（本机 2712 / 3.25 = 834.4615…dp）。
      同时必须套 Math.round，与 setWindowSize 的取整口径保持一致 ——
      否则「浮点初值 vs 整数布局」仍会被判定为变化，白白多广播一次。
    */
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
