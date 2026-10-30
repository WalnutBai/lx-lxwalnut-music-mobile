/**
 * 本地曲库「四档布局」纯逻辑 —— 与下游 1:1 对齐，不含任何 UI。
 *
 * ## ⚠️ 当前状态：**未被任何模块引用，功能未接线**（2026-10-30 18:57 核实）
 * 依据：抓取 Metro 实际下发的图（`http://127.0.0.1:8081/index.bundle?dev=true&minify=false`，
 * 23.2 MB）按内容计数 `libraryLayout` = **0 次**，而同一份图里 `LibraryDrawer` = 12、`hideTabBar` = 8。
 * 也就是说：**「四档布局 / 双指换档」这一整块在界面上并不存在**，页面现在渲染的是
 * `Views/LocalMusic` 自带的「网格 / 列表」两态（数据域，`index.tsx` 的 `viewMode`）。
 * 想真正上线，必须在数据域的列表视图里接这四档（改渲染语义，不是机械接线）。
 * 在那之前本文件只是**规格的可执行化**，不能当「已交付」报。
 *
 * 下游出处（只读参考工程 `F:\Work\XTCMusic\xktmusic`）：
 * - 档位常量：`data/SettingsManager.kt` 的
 *   `LIBRARY_LAYOUT_LIST = 0` / `LIBRARY_LAYOUT_MULTI_ROW = 1` / `LIBRARY_LAYOUT_GRID = 2` / `LIBRARY_LAYOUT_DETAILS = 3`
 * - 列数：`ui/home/HomeScreen.kt:1738-1747`（`libraryLayoutColumnCount`）
 * - 锚点换算：`ui/home/HomeScreen.kt:1761-1767`（`libraryLayoutAnchorSongIndex` / `libraryLayoutItemIndexForSong`）
 * - 循环顺序：`ui/home/HomeScreen.kt:1749-1759`（`nextLibrarySongLayout`，注释明确「列表 → 多行 → 详情 → 封面网格 → 列表」）
 * - 捏合判定：`ui/home/HomeScreen.kt:1769-1779`（`libraryLayoutAfterPinch`，阈值 0.2）
 * - 档位阶梯：`ui/home/LibraryPinchState.kt:266-291`（`LAYOUT_ORDER_*`、`layoutOrder`、`layoutForOrder`）
 *
 * ⚠️ 关于「双指缩放」：下游改的是**档位**，不是连续缩放。手指张开走向封面网格
 * （order 减小），全程没有缩放系数作用在内容上；只有越界阻尼时才有
 * `0.9105 ~ 1.0895` 的临时过拉（`LibraryPinchState.kt:294-324`），松手 350ms 回弹。
 * 本文件只负责档位与锚点换算，视觉过渡不在这一层。
 *
 * 纯函数、无副作用、无 import —— 页面还没定骨架也能先用，两种骨架都用得上。
 */

/** 档位常量：数值必须与下游一致（下游用 int 存 DataStore 偏好，数值变了老用户的偏好会错档）。 */
export const LIBRARY_LAYOUT = {
  LIST: 0,
  MULTI_ROW: 1,
  GRID: 2,
  DETAILS: 3,
} as const

export type LibraryLayout = (typeof LIBRARY_LAYOUT)[keyof typeof LIBRARY_LAYOUT]

// 档位阶梯：GRID 最「缩到最小」（很多小封面），LIST 最「放到最大」（单列大行）。
// 单手张开 → order 减小 → 走向封面网格（`LibraryPinchState.kt:266-272` 的约定）。
const ORDER_GRID = 0
const ORDER_DETAILS = 1
const ORDER_MULTI_ROW = 2
const ORDER_LIST = 3

/** 档位 → 阶梯序号（`LibraryPinchState.kt:275-280`；未知值按 GRID 处理） */
export function libraryLayoutOrder(layout: number): number {
  switch (layout) {
    case LIBRARY_LAYOUT.LIST:
      return ORDER_LIST
    case LIBRARY_LAYOUT.MULTI_ROW:
      return ORDER_MULTI_ROW
    case LIBRARY_LAYOUT.DETAILS:
      return ORDER_DETAILS
    default:
      return ORDER_GRID
  }
}

/** 阶梯序号 → 档位（`LibraryPinchState.kt:282-290`；越界自动夹到两端） */
export function libraryLayoutForOrder(order: number): LibraryLayout {
  const clamped = Math.min(Math.max(order, ORDER_GRID), ORDER_LIST)
  switch (clamped) {
    case ORDER_LIST:
      return LIBRARY_LAYOUT.LIST
    case ORDER_MULTI_ROW:
      return LIBRARY_LAYOUT.MULTI_ROW
    case ORDER_DETAILS:
      return LIBRARY_LAYOUT.DETAILS
    default:
      return LIBRARY_LAYOUT.GRID
  }
}

/**
 * 顶栏「切换视图」按钮的循环：列表 → 多行 → 详情 → 封面网格 → 列表
 * （`HomeScreen.kt:1754-1759`）。三处按钮同源：曲库顶栏 / 本地音乐摘要行 / 歌单详情页。
 */
export function nextLibrarySongLayout(current: number): LibraryLayout {
  switch (current) {
    case LIBRARY_LAYOUT.LIST:
      return LIBRARY_LAYOUT.MULTI_ROW
    case LIBRARY_LAYOUT.MULTI_ROW:
      return LIBRARY_LAYOUT.DETAILS
    case LIBRARY_LAYOUT.DETAILS:
      return LIBRARY_LAYOUT.GRID
    default:
      return LIBRARY_LAYOUT.LIST
  }
}

/**
 * 当前档位下的列数（`HomeScreen.kt:1738-1747`）：
 * 多行 = 竖屏 2 / 横屏 3；网格 = 用户设定（手机默认 2、平板默认 5，范围 1..8）；列表与详情恒 1。
 */
export function libraryLayoutColumnCount(options: {
  layout: number
  landscape: boolean
  gridColumns: number
}): number {
  const { layout, landscape, gridColumns } = options
  if (layout === LIBRARY_LAYOUT.MULTI_ROW) return landscape ? 3 : 2
  if (layout === LIBRARY_LAYOUT.GRID) return Math.min(Math.max(Math.round(gridColumns), 1), 8)
  return 1
}

/**
 * 「切换档位前，当前首行对应第几首歌」（`HomeScreen.kt:1761-1763`）。
 * 切档后要滚回同一首歌，否则用户会跳到不相干的位置。
 */
export function libraryLayoutAnchorSongIndex(firstVisibleItemIndex: number, columns: number): number {
  const first = Math.max(0, Math.floor(firstVisibleItemIndex))
  return columns > 1 ? first * columns : first
}

/** 「第几首歌在第几行」（`HomeScreen.kt:1765-1767`），上面那个的逆运算。 */
export function libraryLayoutItemIndexForSong(songIndex: number, columns: number): number {
  const song = Math.max(0, Math.floor(songIndex))
  return columns > 1 ? Math.floor(song / columns) : song
}

/**
 * 捏合结束时的档位判定（`HomeScreen.kt:1769-1779`）。
 * `scaleDelta` 为正 = 手指张开 = 走向封面网格（order 减小）；阈值 0.2 与下游一致。
 *
 * 注意：下游真正的提交判定在 `LibraryPinchState.finishPinch` 里走的是**速度或位移进度**
 * （`LibraryPinchState.kt:107-124`：速度 ≥500dp/s 看方向，否则 `progress > 0.3`）。
 * 本函数是同一套语义在 RN 侧的入口形态，阈值 0.2 只用于「一次手势是否足够触发换档」，
 * 位移进度与速度判定在调用点实现，别把两者混成一个数。
 */
export function libraryLayoutAfterPinch(
  currentLayout: number,
  scaleDelta: number,
  threshold = 0.2
): LibraryLayout {
  if (scaleDelta >= threshold) return libraryLayoutForOrder(libraryLayoutOrder(currentLayout) - 1)
  if (scaleDelta <= -threshold) return libraryLayoutForOrder(libraryLayoutOrder(currentLayout) + 1)
  return currentLayout as LibraryLayout
}

/**
 * 越界阻尼系数（`LibraryPinchState.kt:294-324`）。
 * 已经是封面网格还继续捏、或已经是列表还继续捏时，不换档，只给一点过拉手感：
 * 返回范围 0.9105 ~ 1.0895，松手回 1。
 */
export function libraryBoundaryElasticScale(rawOverPull: number): number {
  const eased = (raw: number): number => {
    if (raw > 0) {
      const v = Math.min(Math.max(raw / 3, 0), 1)
      return Math.sqrt(v * 0.2) * 0.2
    }
    if (raw < 0) {
      const reverse = (1 - Math.min(Math.max(1 + raw, 0.1), 1)) / 0.9
      return -(Math.sqrt(Math.min(Math.max(reverse, 0), 1) * 0.2) * 0.2)
    }
    return 0
  }
  const scale = 1 + eased(rawOverPull)
  return Math.min(Math.max(scale, 0.9105), 1.0895)
}
