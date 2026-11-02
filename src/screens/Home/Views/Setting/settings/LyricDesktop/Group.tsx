import { memo } from 'react'

import LyricDesktop from './index'

/**
 * 设置首页的「桌面歌词」分组内容（`embedded` 形态：不重复画 Section 标题，
 * 标题由分组卡自己显示）。
 *
 * 2026-11-02：主题设置被拆成侧栏独立页时，桌面歌词没有跟着走 ——
 * 它留在设置首页，占的正是原来「主题与布局」那张卡的位置。
 */
export default memo(() => <LyricDesktop embedded />)
