import { useEffect, useState } from 'react'

/**
 * 工具页（插件 / 主题 / 下载）的全局覆盖层状态。
 *
 * 语义（2026-11-03 用户定稿）：
 *   工具页打开时，**实体页和侧边栏完全不动**（焊在屏幕上），
 *   工具页只是盖在它们上面的一层；关闭时那一层滑走，露出下面原样的界面。
 *
 * 所以这里只维护"当前打开的是哪个工具页"，不碰 nav、不碰抽屉。
 */
/*
  注意：音源测试**不是**工具页（2026-11-03）。
  用户要求它和「插件排序」一样是**独立界面**（自己一个全屏 Modal 盖上来），
  放进工具覆盖层会变成"替换掉插件管理页"，那是两回事。
  见 `screens/Home/Views/SourceTest/index.tsx`。
*/
export type ToolPageKey = 'plugin' | 'theme' | 'download' | 'xiaoai' | 'setting'

let current: ToolPageKey | null = null
const listeners = new Set<(key: ToolPageKey | null) => void>()

export const openToolPage = (key: ToolPageKey) => {
  current = key
  for (const listener of listeners) listener(key)
}

export const closeToolPage = () => {
  /*
    ⚠️ 这里**只改状态**，不做任何跨模块清理（2026-11-03）：
    上一版在这里调 `setSettingDetailTitle`（来自 `@/core/common`），
    结果把一个纯状态模块和 core 搅在一起，`closeToolPage` 中途抛错、
    监听器没被通知 → 工具页关不掉（用户："把侧边栏返回功能删除了"）。
    清理动作改到 `ToolOverlay` 的关闭动画结束时执行。
  */
  current = null
  for (const listener of listeners) listener(null)
}

export const getToolPage = () => current

export const useToolPage = () => {
  const [key, setKey] = useState<ToolPageKey | null>(current)
  useEffect(() => {
    listeners.add(setKey)
    setKey(current)
    return () => {
      listeners.delete(setKey)
    }
  }, [])
  return key
}
