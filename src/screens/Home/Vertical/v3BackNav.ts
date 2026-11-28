import commonState from '@/store/common/state'
import { setNavActiveId } from '@/core/common'
import { COMPONENT_IDS, type NAV_ID_Type } from '@/config/constant'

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

let lastEntityNavId: NAV_ID_Type = 'nav_love'

let visibleIds: string[] = []
export const setVisibleNavIds = (ids: string[]) => {
  visibleIds = ids
}

export const trackEntityNav = (id: NAV_ID_Type) => {
  if (isEntityNav(id)) lastEntityNavId = id
}

export const getLastEntityNavId = () => lastEntityNavId

export const getBackDebugState = () => ({
  current: commonState.navActiveId,
  lastEntityNavId,
  visibleIds,

  screens: commonState.componentIds.map((item) => item.name).join('|'),
})

export const isHomeOnTop = () => {
  const top = commonState.componentIds[commonState.componentIds.length - 1]
  return top == null || top.name === COMPONENT_IDS.home
}

export const backToEntityNav = () => {
  const current = commonState.navActiveId
  if (isEntityNav(lastEntityNavId) && lastEntityNavId !== current) {
    if (__DEV__) {
      console.log(
        `[UI][v3_back] back_to_entity_nav use lastEntityNavId: ${current} -> ${lastEntityNavId}`
      )
    }
    setNavActiveId(lastEntityNavId)
    return
  }

  const index = visibleIds.indexOf(current)
  if (index > 0) {
    for (let i = index - 1; i >= 0; i--) {
      const id = visibleIds[i]
      if (isEntityNav(id)) {
        if (__DEV__) {
          console.log(`[UI][v3_back] back_to_entity_nav find forward: ${current} -> ${id}`)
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

export const isToolNav = () => !isEntityNav(commonState.navActiveId)

export const TOOL_NAV_IDS: ReadonlyArray<string> = [
  'nav_xiaoai',
  'nav_download',
  'nav_plugin_manage',
  'nav_theme',
  'nav_setting',
]

export const shouldShowTopBarBack = () => TOOL_NAV_IDS.includes(commonState.navActiveId)
