import { useMemo } from 'react'

import { NAV_MENUS, SIDEBAR_NAV_IDS } from '@/config/constant'
import { useSettingValue } from '@/store/setting/hook'
import type { Message } from '@/lang'
import type { InitState } from '@/store/common/state'

export type NavGroupKey = 'discover' | 'library' | 'tools'

export const NAV_GROUP_ORDER: NavGroupKey[] = ['discover', 'library', 'tools']

export const NAV_GROUP_TITLE: Record<NavGroupKey, keyof Message> = {
  discover: 'nav_group_discover',
  library: 'nav_group_library',
  tools: 'nav_group_tools',
}

export const NAV_GROUP_SEQUENCE: Record<NavGroupKey, ReadonlyArray<InitState['navActiveId']>> = {
  discover: ['nav_love', 'nav_search', 'nav_top', 'nav_plaza_songlist'],
  library: ['nav_local_music', 'nav_my_playlist', 'nav_songlist', 'nav_onedrive'],
  tools: [],
}

export const NAV_GROUP_OF: Partial<Record<InitState['navActiveId'], NavGroupKey>> = {
  nav_love: 'discover',
  nav_search: 'discover',
  nav_top: 'discover',
  nav_plaza_songlist: 'discover',
  nav_local_music: 'library',
  nav_my_playlist: 'library',
  nav_songlist: 'library',
  nav_onedrive: 'library',
  nav_xiaoai: 'tools',
  nav_plugin_manage: 'tools',
  nav_theme: 'tools',
  nav_download: 'tools',
  nav_setting: 'tools',
}

const bucketMenus = (
  menus: (typeof NAV_MENUS)[number][],
  groupOf: Partial<Record<InitState['navActiveId'], NavGroupKey>>,
  sequenceOf: (key: NavGroupKey) => ReadonlyArray<string>
) => {
  const buckets = new Map<NavGroupKey, (typeof NAV_MENUS)[number][]>(
    NAV_GROUP_ORDER.map((key) => [key, []])
  )
  for (const menu of menus) {
    const key = groupOf[menu.id as InitState['navActiveId']] ?? 'tools'
    buckets.get(key)!.push(menu)
  }
  for (const key of NAV_GROUP_ORDER) {
    const seq = sequenceOf(key)
    const rank = (id: string) => {
      const i = seq.indexOf(id)
      return i === -1 ? seq.length : i
    }
    buckets.get(key)!.sort((a, b) => rank(a.id) - rank(b.id))
  }
  return NAV_GROUP_ORDER.map((key) => ({ key, items: buckets.get(key)! })).filter(
    (group) => group.items.length > 0
  )
}

export type ToolRowId = 'visualizer' | 'recognition' | 'playStats'

export interface SidebarToolRow {
  id: InitState['navActiveId'] | ToolRowId
  icon?: string
}

export const TOOLS_SEQUENCE: ReadonlyArray<SidebarToolRow> = [
  { id: 'nav_xiaoai' },
  { id: 'visualizer', icon: 'svg:web-visualizer' },
  { id: 'recognition', icon: 'svg:music-recognition' },
  { id: 'playStats', icon: 'music_time' },
  // 下载管理：2026-11-03 起是**导航页**（pager，与插件管理同档），不再是 push 出来的蒙版屏
  { id: 'nav_download' },
  { id: 'nav_plugin_manage' },
  // 「主题管理」紧跟在「插件管理」下面（2026-11-02 用户要求）
  { id: 'nav_theme' },
  { id: 'nav_setting' },
]

const TOOLS_SEQUENCE_IDS: ReadonlyArray<string> = TOOLS_SEQUENCE.map((row) => row.id)

const TOOL_ROWS_SUPERSEDED: ReadonlyArray<ToolRowId> = ['recognition', 'playStats']
export const SIDEBAR_TOOL_ROWS = TOOLS_SEQUENCE.filter(
  (row) => !TOOL_ROWS_SUPERSEDED.includes(row.id as ToolRowId)
)

export const SIDEBAR_FOOTER_SEQUENCE = [
  { id: 'back_home', icon: 'home' },
  { id: 'nav_exit', icon: 'exit2' },
] as const
export type SidebarFooterId = (typeof SIDEBAR_FOOTER_SEQUENCE)[number]['id']

export const orderNavMenus = (menus: (typeof NAV_MENUS)[number][]) => {
  const buckets = new Map<NavGroupKey, (typeof NAV_MENUS)[number][]>(
    NAV_GROUP_ORDER.map((key) => [key, []])
  )
  for (const menu of menus) {
    const key = NAV_GROUP_OF[menu.id as InitState['navActiveId']] ?? 'tools'
    buckets.get(key)!.push(menu)
  }
  for (const key of NAV_GROUP_ORDER) {
    const seq: ReadonlyArray<string> =
      key === 'tools' ? TOOLS_SEQUENCE_IDS : NAV_GROUP_SEQUENCE[key]
    const rank = (id: string) => {
      const i = seq.indexOf(id)
      return i === -1 ? seq.length : i
    }
    buckets.get(key)!.sort((a, b) => rank(a.id) - rank(b.id))
  }
  return NAV_GROUP_ORDER.flatMap((key) => buckets.get(key)!)
}

export const useSidebarNav = () => {
  const navStatus = useSettingValue('common.navStatus')
  const splitLeaderboard = useSettingValue('common.splitLeaderboard')

  const menus = useMemo(() => {
    const allowedIds: Partial<Record<InitState['navActiveId'], boolean>> = {
      nav_search: true,
      nav_love: true,
      nav_my_playlist: true,
      nav_xiaoai: true,
      nav_local_music: true,
      nav_songlist: false,
      nav_top: true,
      nav_plaza_songlist: splitLeaderboard,
      nav_onedrive: true,
      nav_plugin_manage: true,
      nav_theme: true,
      nav_download: true,
      nav_setting: true,
    }
    /*
      ⚠️ id 来源必须是**静态清单** `SIDEBAR_NAV_IDS`，不能吃持久化的 `common.navOrder`：
      组内顺序早已写死（`NAV_GROUP_SEQUENCE` / `TOOLS_SEQUENCE`），`navOrder` 只剩"哪些页存在"的作用，
      而它存在盘上、不会被新版本重写 —— 于是**新增的页面在老设备上永远不出现**。
      2026-11-02 的现场：`nav_download` 加进来后，老 `navOrder` 里没有它，pager 便没有这一页，
      点「下载」只剩一个白屏 + 标题。
      `navStatus`（用户显隐开关）仍然生效，所以"不显示某个入口"的语义没变。
    */
    return SIDEBAR_NAV_IDS.filter((id) => allowedIds[id])
      .map((id) => NAV_MENUS.find((menu) => menu.id === id))
      .filter(
        (menu): menu is (typeof NAV_MENUS)[number] =>
          menu !== undefined && (menu.id === 'nav_setting' || (navStatus[menu.id] ?? true))
      )
  }, [navStatus, splitLeaderboard])

  const groups = useMemo(
    () =>
      bucketMenus(menus, NAV_GROUP_OF, (key) =>
        key === 'tools' ? TOOLS_SEQUENCE_IDS : NAV_GROUP_SEQUENCE[key]
      ),
    [menus]
  )

  const ordered = useMemo(() => orderNavMenus(menus), [menus])

  const menuMap = useMemo(() => {
    const map = new Map<string, (typeof NAV_MENUS)[number]>()
    ordered.forEach((menu) => map.set(menu.id, menu))
    return map
  }, [ordered])

  return { menus, ordered, groups, menuMap }
}
