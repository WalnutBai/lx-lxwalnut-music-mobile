import { createContext, useContext } from 'react'

/**
 * 播放栏实际渲染高度（dp）。
 * 由 PlayerBar 通过 onLayout 测量后上报，浮动栏读取后动态计算 bottom 位置。
 * 默认 0：Provider 未挂载时浮动栏 fallback 到 bottomInset + 估算值。
 */
const PlayerBarHeightContext = createContext(0)

export const PlayerBarHeightProvider = PlayerBarHeightContext.Provider

/**
 * 获取播放栏实际高度（dp）。
 * 返回 0 表示 Provider 尚未挂载（首次渲染），调用方应 fallback 到安全估算值。
 */
export const usePlayerBarHeight = () => useContext(PlayerBarHeightContext)
