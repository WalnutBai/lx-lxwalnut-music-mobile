import { useSyncExternalStore } from 'react'

/**
 * 抽屉开合标记 —— 一个极简外部 store，只服务「抽屉正在平移」这一个事实。
 *
 * ## 为什么不用 React state 往上提
 * 需要知道这件事的只有抽屉里的**背景层**（`DrawerNav` 的真高斯层）。若把标记做进
 * `DrawerLayoutFixed` 的 state 再往下传，每次开合都会让 `DrawerNav` 整棵树重渲染一遍 ——
 * 而这恰恰是开合动画最不该发生的时刻（见 `DrawerLayoutFixed.tsx:112-114` 的 layered 注释：
 * 动画首帧的纹理构建 25~29ms 就是这么叠出来的）。
 *
 * 走外部 store + `useSyncExternalStore`，订阅粒度可以压到「只订阅它的那个组件」，
 * 抽屉本体与该组件在开合前后各只重渲染一次，不牵连整棵树。
 *
 * ## 语义
 * - `true`  = 抽屉正在做开合动画（含手势拖动后的回弹/关闭）
 * - `false` = 静止（完全打开或完全关闭）
 *
 * 消费点据此**只做一件**事：开合期间让真高斯层改用冻结帧（`freezeBlur`），
 * 动画结束后立刻恢复实时高斯 —— 不能常驻冻结，否则换歌时背景图不跟着变。
 */
let transitioning = false
const listeners = new Set<() => void>()

const emit = () => {
  listeners.forEach((listener) => {
    listener()
  })
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = (): boolean => transitioning

/** 服务端快照（RN 无 SSR，仅为满足 useSyncExternalStore 签名，恒等于当前值） */
const getServerSnapshot = getSnapshot

export const setDrawerTransitioning = (next: boolean): void => {
  if (next === transitioning) return
  transitioning = next
  emit()
}

/*
  不导出 `getDrawerTransitioning()`（2026-10-30 按管理员指示删掉）：全仓零消费 ——
  读侧唯一入口是 `useDrawerTransitioning()`，多一个裸读口只会诱使别人绕开订阅
  （读了不订阅 = 拿到永远不更新的值，是这类外部 store 最典型的坑）。
  需要「当前值」的场景一律走 hook。
*/

export const useDrawerTransitioning = (): boolean =>
  useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
