import { useMemo } from 'react'

import { NAV_MENUS, SIDEBAR_NAV_IDS, type NAV_ID_Type } from '@/config/constant'
import { useSettingValue } from '@/store/setting/hook'
import type { Message } from '@/lang'
import type { InitState } from '@/store/common/state'

type NavGroupKey = 'discover' | 'library' | 'tools'

const NAV_GROUP_ORDER: NavGroupKey[] = ['discover', 'library', 'tools']

export const NAV_GROUP_TITLE: Record<NavGroupKey, keyof Message> = {
  discover: 'nav_group_discover',
  library: 'nav_group_library',
  tools: 'nav_group_tools',
}

const NAV_GROUP_SEQUENCE: Record<NavGroupKey, ReadonlyArray<InitState['navActiveId']>> = {
  discover: ['nav_love', 'nav_search', 'nav_top', 'nav_plaza_songlist'],
  // 「云盘」与「我的」对调（2026-11-05 用户要求）：本地音乐 → 云盘 → 我的
  library: ['nav_local_music', 'nav_onedrive', 'nav_my_playlist'],
  tools: [],
}

export const NAV_GROUP_OF: Partial<Record<InitState['navActiveId'], NavGroupKey>> = {
  nav_love: 'discover',
  nav_search: 'discover',
  nav_top: 'discover',
  nav_plaza_songlist: 'discover',
  nav_local_music: 'library',
  nav_my_playlist: 'library',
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

type ToolRowId = 'visualizer' | 'recognition' | 'playStats'

interface SidebarToolRow {
  id: InitState['navActiveId'] | ToolRowId
  icon?: string
}

const TOOLS_SEQUENCE: ReadonlyArray<SidebarToolRow> = [
  { id: 'nav_xiaoai' },
  { id: 'recognition', icon: 'svg:music-recognition' },
  { id: 'playStats', icon: 'music_time' },
  { id: 'nav_download' },
  { id: 'nav_plugin_manage' },
  { id: 'nav_theme' },
  // 可视化排在「主题设置」下面（2026-11-05 用户要求）
  { id: 'visualizer', icon: 'svg:web-visualizer' },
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

export const SIDEBAR_MENU_LABEL: Partial<Record<string, keyof Message>> = {
  nav_love: 'bottom_nav_home',
  nav_top: 'bottom_nav_top',
  nav_my_playlist: 'bottom_nav_mine',
  nav_onedrive: 'nav_drive',
  visualizer: 'nav_web_visualizer',
}

export const sidebarMenuLabel = (id: string) => SIDEBAR_MENU_LABEL[id] ?? (id as keyof Message)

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
      nav_top: true,
      nav_plaza_songlist: splitLeaderboard,
      nav_onedrive: true,
      nav_plugin_manage: true,
      nav_theme: true,
      nav_download: true,
      nav_setting: true,
    }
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

export const useSidebarToolRows = () => {
  const navStatus = useSettingValue('common.navStatus')
  return useMemo(
    () => SIDEBAR_TOOL_ROWS.filter((row) => navStatus[row.id as LX.SidebarToggleId] ?? true),
    [navStatus]
  )
}

export interface SidebarDisplayGroup {
  key: NavGroupKey
  title: keyof Message
  items: ReadonlyArray<{ id: string; icon: string }>
}

export const getSidebarDisplayGroups = (
  splitLeaderboard: boolean
): ReadonlyArray<SidebarDisplayGroup> =>
  NAV_GROUP_ORDER.map((key) => ({
    key,
    title: NAV_GROUP_TITLE[key],
    items: [
      ...orderNavMenus(
        NAV_MENUS.filter(
          (menu) =>
            (SIDEBAR_NAV_IDS as ReadonlyArray<string>).includes(menu.id) &&
            menu.id !== 'nav_setting' &&
            (splitLeaderboard || menu.id !== 'nav_plaza_songlist') &&
            (NAV_GROUP_OF[menu.id as NAV_ID_Type] ?? 'tools') === key
        )
      ),
      ...(key === 'tools' ? [{ id: 'visualizer', icon: 'svg:web-visualizer' }] : []),
    ],
  })).filter((group) => group.items.length > 0)
