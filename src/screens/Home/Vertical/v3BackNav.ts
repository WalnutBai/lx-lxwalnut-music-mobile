import commonState from '@/store/common/state'
import { setNavActiveId } from '@/core/common'
import type { NAV_ID_Type } from '@/config/constant'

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

/** 当前可见的导航页顺序（由 `Main` 注册）。返回时按它向前找最近的实体页 */
let visibleIds: string[] = []
export const setVisibleNavIds = (ids: string[]) => {
  visibleIds = ids
}

/** 由 `Main.tsx` 在 `navActiveId` 变化时调用，只在落到实体页时更新 */
export const trackEntityNav = (id: NAV_ID_Type) => {
  if (isEntityNav(id)) lastEntityNavId = id
}

export const getLastEntityNavId = () => lastEntityNavId

export const getBackDebugState = () => ({
  current: commonState.navActiveId,
  lastEntityNavId,
  visibleIds,
  /** 组件栈（RNN 的 appear/disappear 维护）：用于判断上面是否压着 screen / modal */
  screens: commonState.componentIds.map((item) => item.name).join('|'),
})

export const isHomeOnTop = () => {
  return commonState.componentIds.length <= 1
}

export const backToEntityNav = () => {
  const current = commonState.navActiveId
  if (isEntityNav(lastEntityNavId) && lastEntityNavId !== current) {
    if (__DEV__) {
      console.log(`[v3Back] backToEntityNav 用 lastEntityNavId：${current} → ${lastEntityNavId}`)
    }
    setNavActiveId(lastEntityNavId)
    return
  }
  // 兜底：按可见顺序向前找最近实体页
  const index = visibleIds.indexOf(current)
  if (index > 0) {
    for (let i = index - 1; i >= 0; i--) {
      const id = visibleIds[i]
      if (isEntityNav(id)) {
        if (__DEV__) {
          console.log(`[v3Back] backToEntityNav 向前找：${current} → ${id}`)
        }
        setNavActiveId(id as NAV_ID_Type)
        return
      }
    }
  }
  if (__DEV__) {
    console.log(
      `[v3Back] backToEntityNav 兜底（可能无效）：current=${current} last=${lastEntityNavId} visible=${visibleIds.join('|')}`
    )
  }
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

export const shouldShowTopBarBack = () => TOOL_NAV_IDS.includes(commonState.navActiveId)
