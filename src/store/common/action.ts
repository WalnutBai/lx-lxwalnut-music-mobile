import state, { type InitState } from './state'
import { type COMPONENT_IDS } from '@/config/constant'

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
    state.componentIds.push({ name, id })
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
    const previousId = state.navActiveId
    console.log('[OrientationTrace] navActiveId 最终赋值', {
      previousId,
      nextId: id,
      changed: previousId !== id,
      callerStack: new Error().stack,
      reason: 'store/common/action.ts setter received navigation state',
    })
    state.navActiveId = id
    if (id != 'nav_setting' && id != 'nav_play_history') state.lastNavActiveId = id
    global.state_event.navActiveIdUpdated(id)
  },
  setLastNavActiveId(id: InitState['navActiveId']) {
    state.lastNavActiveId = id
  },
  setBgPic(pic: string | null) {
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
  /** 登记一次「子页面整屏覆盖」请求，首页对应导航页的顶栏会被隐藏 */
  requestFullscreenDetail(navId: string) {
    const counts = { ...state.fullscreenDetailCounts }
    counts[navId] = (counts[navId] ?? 0) + 1
    state.fullscreenDetailCounts = counts
    console.log('[RotTrace] requestFullscreenDetail', { navId, counts: { ...counts } })
    global.state_event.fullscreenDetailUpdated(counts)
  },
  /** 释放一次「子页面整屏覆盖」请求，计数归零后首页顶栏恢复 */
  releaseFullscreenDetail(navId: string) {
    const current = state.fullscreenDetailCounts[navId] ?? 0
    console.log('[RotTrace] releaseFullscreenDetail 进入', {
      navId,
      current,
      counts: { ...state.fullscreenDetailCounts },
    })
    if (current <= 0) return
    const counts = { ...state.fullscreenDetailCounts }
    const next = current - 1
    if (next > 0) counts[navId] = next
    else delete counts[navId]
    state.fullscreenDetailCounts = counts
    global.state_event.fullscreenDetailUpdated(counts)
  },
  /**
   * 清空所有「整屏覆盖」登记（窗口方向翻转时由 utils/windowSizeTools.ts 调用）。
   * ⚠️ Home 外壳是 `isHorizontalMode ? <Horizontal/> : <Vertical/>` 二选一渲染，
   * 方向一翻就整树换树，旧树里的详情覆盖层必然被卸载，它登记的标记必须一起作废。
   * 不在这里提前清掉的话：新树在 render 阶段就已经读走了旧计数快照（此时旧树的卸载清理还没跑），
   * 而新树的状态订阅要等 effect 才建立、之后再也收不到那一次释放事件 → 首页顶栏永久不显示。
   */
  resetFullscreenDetail() {
    if (!Object.keys(state.fullscreenDetailCounts).length) return
    state.fullscreenDetailCounts = {}
    console.log('[RotTrace] resetFullscreenDetail', { reason: '窗口方向翻转，旧树的覆盖层登记作废' })
    global.state_event.fullscreenDetailUpdated(state.fullscreenDetailCounts)
  },
}
