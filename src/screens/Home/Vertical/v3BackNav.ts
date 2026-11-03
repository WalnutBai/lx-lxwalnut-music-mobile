import commonState from '@/store/common/state'
import { setNavActiveId } from '@/core/common'
import type { NAV_ID_Type } from '@/config/constant'

/**
 * 样式三的「实体页 / 工具页」返回语义（2026-11-03 用户定义）。
 *
 * · **实体页**（侧边栏发现 + 音乐库）：首页 / 搜索 / 榜单 / 本地音乐 / 我的 / 云盘。
 *   它们是顶层页，返回 = 交给系统（回桌面）。
 * · **工具页**（侧边栏工具组）：小爱协同 / 下载 / 插件 / 主题 / 设置。
 *   它们是叠在实体页之上的次级页，返回 = 回到进入它之前那个实体页。
 *
 * 顶栏左侧按钮据此切换：实体页显示汉堡（开抽屉），工具页显示返回箭头。
 */
export const ENTITY_NAV_IDS: ReadonlyArray<NAV_ID_Type> = [
  'nav_love',
  'nav_search',
  'nav_top',
  'nav_plaza_songlist',
  'nav_local_music',
  'nav_my_playlist',
  'nav_onedrive',
  'nav_webdav',
]

export const isEntityNav = (id: string) => ENTITY_NAV_IDS.includes(id as NAV_ID_Type)

/** 最近一次停留的实体页（工具页返回的目标） */
let lastEntityNavId: NAV_ID_Type = 'nav_love'

/** 由 `Main.tsx` 在 `navActiveId` 变化时调用，只在落到实体页时更新 */
export const trackEntityNav = (id: NAV_ID_Type) => {
  if (isEntityNav(id)) lastEntityNavId = id
}

export const getLastEntityNavId = () => lastEntityNavId

/** 工具页返回：切回上一个实体页 */
export const backToEntityNav = () => {
  setNavActiveId(lastEntityNavId)
}

/** 当前页是否工具页（顶栏要显示返回箭头而不是汉堡） */
export const isToolNav = () => !isEntityNav(commonState.navActiveId)

/** 工具页显式清单：判断只认它们，认不出来一律当实体页（宁可多显示汉堡） */
export const TOOL_NAV_IDS: ReadonlyArray<string> = [
  'nav_xiaoai',
  'nav_download',
  'nav_plugin_manage',
  'nav_theme',
  'nav_setting',
]

/**
 * 顶栏该不该显示「返回」。
 *
 * ⚠️ 2026-11-03 第二版：改成**工具页白名单**判断。
 * 上一版用 `!isEntityNav()`（实体页黑名单）—— 实体页清单漏一个，
 * 它就会被当成工具页、把汉堡换成返回（用户报「首页等实体界面的侧边按钮被删了」）。
 * 白名单的失效方向是安全的：认不出来 → 显示汉堡，绝不吞掉抽屉入口。
 */
export const shouldShowTopBarBack = () => TOOL_NAV_IDS.includes(commonState.navActiveId)
