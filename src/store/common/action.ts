import state, { type InitState } from './state'
import { type COMPONENT_IDS } from '@/config/constant'
import { oscLog } from '@/utils/debugOscillation'

export default {
  setFontSize(size: number) {
    state.fontSize = size
    global.state_event.fontSizeUpdated(size)
  },
  setStatusbarHeight(size: number) {
    if (state.statusbarHeight == size) return
    state.statusbarHeight = size
    global.state_event.statusbarHeightUpdated(size)
  },
  setComponentId(name: COMPONENT_IDS, id: string) {
    if (state.componentIds.some((item) => item.id === id)) return
    state.componentIds.push({ name, id })
    global.state_event.componentIdsUpdated([...state.componentIds])
  },
  resetComponentIds() {
    if (!state.componentIds.length) return
    state.componentIds = []
    global.state_event.componentIdsUpdated([...state.componentIds])
  },
  removeComponentId(id: string) {
    const initialLength = state.componentIds.length
    state.componentIds = state.componentIds.filter((item) => item.id !== id)
    if (state.componentIds.length < initialLength) {
      global.state_event.componentIdsUpdated([...state.componentIds])
    }
  },
  setNavActiveId(id: InitState['navActiveId']) {
    state.navActiveId = id
    if (id != 'nav_setting' && id != 'nav_play_history') state.lastNavActiveId = id
    global.state_event.navActiveIdUpdated(id)
  },
  setLastNavActiveId(id: InitState['navActiveId']) {
    state.lastNavActiveId = id
  },
  setBgPic(pic: string | null) {
    if (state.bgPic === pic) {
      return
    }
    state.bgPic = pic
    global.state_event.bgPicUpdated(pic)
  },
  setSourceNames(names: InitState['sourceNames']) {
    state.sourceNames = names
    global.state_event.sourceNamesUpdated(names)
  },
  setPlaylistTitle(title: string | null) {
    state.playlistTitle = title
    global.state_event.playlistTitleUpdated(title)
  },
  setSettingDetailTitle(title: string | null) {
    state.settingDetailTitle = title
    global.lx.settingDetailTitle = title
    global.lx.settingDetailActive = Boolean(title)
    global.state_event.settingDetailTitleUpdated(title)
  },
  requestFullscreenDetail(navId: string) {
    const counts = { ...state.fullscreenDetailCounts }
    counts[navId] = (counts[navId] ?? 0) + 1
    state.fullscreenDetailCounts = counts
    global.state_event.fullscreenDetailUpdated(counts)
  },
  releaseFullscreenDetail(navId: string) {
    const current = state.fullscreenDetailCounts[navId] ?? 0
    if (current <= 0) return
    const counts = { ...state.fullscreenDetailCounts }
    const next = current - 1
    if (next > 0) counts[navId] = next
    else delete counts[navId]
    state.fullscreenDetailCounts = counts
    global.state_event.fullscreenDetailUpdated(counts)
  },
  resetFullscreenDetail() {
    if (!Object.keys(state.fullscreenDetailCounts).length) return
    oscLog('reset-fullscreen-detail', {
      count: Object.keys(state.fullscreenDetailCounts).length,
    })
    state.fullscreenDetailCounts = {}
    global.state_event.fullscreenDetailUpdated(state.fullscreenDetailCounts)
  },
}
