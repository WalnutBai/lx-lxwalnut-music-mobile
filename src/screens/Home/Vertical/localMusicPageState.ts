/**
 * 「本地音乐页」在首页 nav 容器里的显隐决策（纯函数）。
 *
 * 背景（2026-11-18 修的空白页 bug）：`LocalMusicPage` 用 `visible` 状态控制是否挂载，
 * 主题/语言事件到来时会卸载它以便下次重建。但本页属于 `isOwnHeaderPage`（自己画标题栏），
 * 一旦在**当前可见**时被卸载，整页连标题栏都没了；而设置页是覆盖层（不改 navActiveId），
 * 关掉覆盖层不会触发恢复，抽屉点当前页又被短路 → 永久空白，只能重启。
 *
 * 所以规则是：
 * - `themeUpdated`   + 当前就在本页 → 保持挂载（配色由 ThemeProvider 刷新）
 * - `languageChanged`+ 当前就在本页 → 重建子树（文案要换，但不能卸载成空白）
 * - 任一事件 + 不在本页 → 卸载（下次进入时重建）
 * - `navActiveIdUpdated` 指向本页 → 恢复显示
 */

export type HomePageEvent = 'navActiveIdUpdated' | 'themeUpdated' | 'languageChanged'

export type HomePageAction = 'show' | 'hide' | 'remount' | 'ignore'

export const decideHomePageAction = (input: {
  event: HomePageEvent
  /** 本页的 nav id，例如 'nav_local_music' */
  pageId: string
  /** 当前激活的 nav id（实时值，不是挂载时快照） */
  navActiveId: string
  /** 仅 `navActiveIdUpdated` 用：事件携带的目标页 id */
  targetId?: string
}): HomePageAction => {
  const isCurrent = input.navActiveId === input.pageId

  if (input.event === 'navActiveIdUpdated') {
    return input.targetId === input.pageId ? 'show' : 'ignore'
  }

  if (!isCurrent) return 'hide'

  // 当前就在本页：不能卸载（会整页空白），语言变化用重建代替
  return input.event === 'languageChanged' ? 'remount' : 'ignore'
}
