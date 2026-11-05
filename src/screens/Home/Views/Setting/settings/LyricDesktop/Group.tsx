import { memo } from 'react'

import LyricDesktop from './index'

/**
 * 设置首页「桌面歌词」分组的内容。
 *
 * 2026-11-02：主题设置被拆成侧栏独立页时，桌面歌词没有跟着走 ——
 * 它留在设置首页，占的正是原来「主题与布局」那张卡的位置。
 *
 * ⚠️ 2026-11-04：之前这里用的是 `embedded` 形态（只渲染子项、不要 Section 标题），
 * 结果进详情后**没有卡片容器** —— 别的分组（基础设置等）都是 `Section` 包着的玻璃卡。
 * 现在改回默认形态：带 `Section` 标题 + `SectionCard` 背景，与其它分组一致。
 * 标题重复（页面标题 + 分组标题）是既有风格，基础设置也一样。
 */
export default memo(() => <LyricDesktop />)
