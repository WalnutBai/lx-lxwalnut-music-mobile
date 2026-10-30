import state, { type InitState } from './state'
import { type COMPONENT_IDS } from '@/config/constant'
// 埋点用（测量域，纯日志，自带 `__DEV__` 早退）：`drawerPerfProbe` 只依赖 `webPlayerLog`，
// 不回引 store，没有循环依赖。见下面 `setBgPic` 的说明。
import { bgPicProbe } from '@/utils/drawerPerfProbe'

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
    state.navActiveId = id
    if (id != 'nav_setting' && id != 'nav_play_history') state.lastNavActiveId = id
    global.state_event.navActiveIdUpdated(id)
  },
  setLastNavActiveId(id: InitState['navActiveId']) {
    state.lastNavActiveId = id
  },
  /*
    背景图（`useBgPic` 的唯一写口）—— 必须带等值早退，与上面 `setStatusbarHeight` 同一模式。

    为什么：`bgPicUpdated` 是一条**无差别广播**，`useBgPic`（`store/common/hook.ts:127-138`）
    在 `src/` 里有 8 个消费点（PageContent:80 / DrawerNav / MusicActionSheet:90 / PlayerPlaylist:120 /
    PlayDetail 的 HeaderNew:94 与两处 Lyric:240、:214 / SettingPopup/index.tsx:161），其中
    `DrawerNav.tsx` 是整棵侧栏菜单树 + `Header` + footer 跟着重渲染（关闭态也照吃，见
    `components/common/DrawerLayoutFixed.tsx` 的 `renderNavigationView()` 无条件挂载）。
    同一个 URL 被重复上报（`theme.dynamicBg` 连开关两次、配置项批量写回、同一张图 prefetch 回调多次）
    在旧实现里会重复广播 → 重复唤醒整树。同图重播没有任何消费者需要：`useBgPic` 只是把值塞进
    `useState`，值相同 React 本来就不产生可见更新。

    ⚠️ 只挡「**同一个值**的重复广播」。换歌换封面是**新值**，该广播照旧 —— 这条不减少一次真实换图
    的唤醒成本，别拿它当「切歌不再打醒抽屉」的依据。

    ⚠️ 埋点（下面两处 `bgPicProbe`）：代码里这行早退自证不了「调用方到底会不会连报同值」，
    所以必须靠运行计数把这条从「推理成立」变成「可数」。探针本体在
    `src/utils/drawerPerfProbe.ts`（测帧域，自带 `__DEV__` 早退），这里再加一层 `__DEV__`
    条件 —— release 里 `__DEV__` 是编译期常量 false，整个分支会被摇掉，**产品行为零改动**。
    口径是「广播次数」，不是帧率（群规第 9 条）。这段埋点可整段删除。
  */
  setBgPic(pic: string | null) {
    if (state.bgPic === pic) {
      if (__DEV__) bgPicProbe(pic, true)
      return
    }
    state.bgPic = pic
    global.state_event.bgPicUpdated(pic)
    if (__DEV__) bgPicProbe(pic, false)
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
    global.state_event.fullscreenDetailUpdated(counts)
  },
  /** 释放一次「子页面整屏覆盖」请求，计数归零后首页顶栏恢复 */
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
    global.state_event.fullscreenDetailUpdated(state.fullscreenDetailCounts)
  },
}
