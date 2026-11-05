import { Animated } from 'react-native'

/* 取证日志已清理（2026-11-03）：`[ABC]` 计时、`[ABC-PAGE]` 页面角色日志全部删除，
   只保留帧率探针 `drawerProbeTransition`（抽屉与工具页共用，便于对比）。 */

/**
 * 首页「整块推走」的唯一进度值。
 *
 * 0 = 静止（当前页就位，侧栏在原处）
 * 0 → 1 = **侧栏 + 当前页作为一整块**向左平移一屏，目标页同时从右侧进入
 *
 * ⚠️ 这个值由 `Vertical/Main.tsx` 驱动，但消费者在 `Vertical/Content.tsx` ——
 * 因为要"推走侧栏"，位移必须作用在 `DrawerLayoutFixed` 外面那一层（侧栏是它的 overlay，
 * 只有包住整个 drawer host 才带得动）。上游 MusicFree 用的是原生栈 push（新页全屏覆盖），
 * 我们没有栈，只能把这个整块位移做出来。
 */
export const homePageTransitionProgress = new Animated.Value(0)

/**
 * 动画落定（或手势收尾）时通知外部：此刻宿主已经停在 -W，侧栏已经滑出屏幕，
 * 需要**瞬间**把抽屉状态落成「关闭」，否则宿主归位时它会跟着弹回来。
 */
let settleHandler: (() => void) | null = null

export const registerHomePageSettle = (handler: () => void) => {
  settleHandler = handler
  return () => {
    if (settleHandler === handler) settleHandler = null
  }
}

export const notifyHomePageSettle = () => {
  settleHandler?.()
}

/**
 * 「无动画展开抽屉」的注册点（2026-11-03）。
 * 工具页返回实体页时，抽屉要看起来一直开着 —— 用 `changeMenuVisible(true)` 会播滑入动画，
 * 视觉上就是"关掉再打开"。这里直接走 `DrawerLayoutFixed.openDrawerInstant()`。
 */
let openInstantHandler: (() => void) | null = null

export const registerHomePageOpenInstant = (handler: () => void) => {
  openInstantHandler = handler
  return () => {
    if (openInstantHandler === handler) openInstantHandler = null
  }
}

export const notifyHomePageOpenInstant = () => {
  openInstantHandler?.()
}
