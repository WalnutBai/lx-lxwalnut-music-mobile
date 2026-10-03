import { createContext, useContext } from 'react'

/**
 * 样式四底栏实际渲染高度（dp）。
 * 由 BottomNav 通过 onLayout 测量后经 Content（样式四分支）上报；
 * 悬浮播放栏读取后把自身 bottom 抬高底栏高度，避免盖在底栏上。
 * 默认 0：非样式四布局没有底栏，Provider 未挂载时所有消费方拿到 0（行为与旧版完全一致）。
 */
const BottomNavHeightContext = createContext(0)

export const BottomNavHeightProvider = BottomNavHeightContext.Provider

/**
 * 获取样式四底栏高度（dp）。
 * 返回 0 表示当前布局没有底栏（非样式四 / 底栏未挂载），调用方无需让位。
 */
export const useBottomNavHeight = () => useContext(BottomNavHeightContext)
