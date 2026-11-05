import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSettingDetailTitle, useHideHomeHeader } from '@/store/common/hook'
import {
  Animated,
  Dimensions,
  Easing,
  Keyboard,
  PanResponder,
  useWindowDimensions,
  View,
} from 'react-native'
import SearchPage from './SearchPage'
import HomePage from './HomePage'
import LeaderboardPage from './LeaderboardPage'

import Setting from '../Views/Setting'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import { getLastDriveNavId, getLastOnlinePlaylistNavId, setNavActiveId } from '@/core/common'
import { navigations } from '@/navigation'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { closeToolPage, getToolPage } from '@/core/toolOverlay'
import { requestSettingDetailBack } from '@/core/common'
import {
  backToEntityNav,
  getBackDebugState,
  getLastEntityNavId,
  isHomeOnTop,
  isEntityNav,
  setVisibleNavIds,
  trackEntityNav,
  TOOL_NAV_IDS,
} from './v3BackNav'
import { openMv } from '@/core/mv'
import settingState from '@/store/setting/state'
import OnlinePlaylist from '../Views/OnlinePlaylist'
import { NAV_MENUS, SIDEBAR_NAV_IDS, type NAV_ID_Type } from '@/config/constant.ts'
import { useSettingValue } from '@/store/setting/hook.ts'

import OnlineDrive from '../Views/OnlineDrive'
import XiaoaiSpeaker from '../Views/XiaoaiSpeaker'
import LocalMusic from '../Views/LocalMusic'
import Header, { isOwnHeaderPage } from './Header'
import { useTheme } from '@/store/theme/hook'
import { drawerProbeTransition } from '@/utils/drawerPerfProbe'
import { orderNavMenus } from '../sidebarNav'
import {
  homePageTransitionProgress,
  notifyHomePageOpenInstant,
  notifyHomePageSettle,
} from './homePageTransition'

const hideKeys = ['list.isShowAlbumName'] as Readonly<Array<keyof LX.AppSetting>>

/** 切页动画时长（播放详情页是 300ms，覆盖转场的观感偏快，这里给到 340ms） */
const ANIM_DURATION = 340

const ANIM_EASING = Easing.out(Easing.quad)

/** 手指拖动占比超过这个值（或甩得够快）就完成切页，否则回弹 */
const SETTLE_THRESHOLD = 0.25

type NavTransition = { from: number; to: number; direction: 1 | -1 }

const isMenuVisible = (id: NAV_ID_Type, navStatus: Partial<Record<NAV_ID_Type, boolean>>) =>
  id !== 'nav_play_history' && (id === 'nav_setting' || (navStatus[id] ?? true))

const XiaoaiSpeakerPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_xiaoai')
  const component = useMemo(() => <XiaoaiSpeaker />, [])
  useEffect(() => {
    let currentId: CommonState['navActiveId'] = commonState.navActiveId
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      currentId = id
      // 同步挂载，理由见 `SongListPage` 里同一处
      if (id == 'nav_xiaoai') setVisible(true)
    }
    const handleHide = () => {
      if (currentId != 'nav_setting') return
      setVisible(false)
    }
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (keys.some((k) => hideKeys.includes(k))) handleHide()
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('themeUpdated', handleHide)
    global.state_event.on('languageChanged', handleHide)
    global.state_event.on('configUpdated', handleConfigUpdated)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('themeUpdated', handleHide)
      global.state_event.off('languageChanged', handleHide)
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [])

  return visible ? component : null
}

const LocalMusicPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_local_music')
  const component = useMemo(() => <LocalMusic toolsTarget="header" />, [])
  useEffect(() => {
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      // 同步挂载，理由见 `SongListPage` 里同一处
      if (id == 'nav_local_music') setVisible(true)
    }
    const handleHide = () => {
      setVisible(false)
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('themeUpdated', handleHide)
    global.state_event.on('languageChanged', handleHide)
    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('themeUpdated', handleHide)
      global.state_event.off('languageChanged', handleHide)
    }
  }, [])

  return visible ? component : null
}

const SettingPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_setting')
  const component = useMemo(() => <Setting />, [])
  useEffect(() => {
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      // 同步挂载，理由见 `SongListPage` 里同一处
      if (id == 'nav_setting') setVisible(true)
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
    }
  }, [])
  return visible ? component : null
}

type PageRole = 'active' | 'outgoing' | 'incoming' | 'hidden'

/**
 * 单张页面层。**只有被渲染的那一两张页面才会存在**（见 `Main` 的注释）。
 *
 * 位置：
 *   active / outgoing → 铺满容器（本地 0，跟着宿主左移出去）
 *   incoming          → 停在本容器右侧一屏（`left: '100%'`），被宿主左移带进来
 *
 * 这里的日志是取证用的，定位完删。
 */
const PUSH_RATIO = 0.3

const PageLayer = memo(
  ({
    navId,
    role,
    offset,
    progress,
    content,
  }: {
    navId: NAV_ID_Type
    role: PageRole
    /** 窗口宽度（每页平移一屏的距离） */
    offset: number
    /** 0 → 1 的进度（`Main` 驱动，引用稳定） */
    progress: Animated.Value
    /**
     * ⚠️ 必须是**稳定引用**（来自 `pageComponents` 的 useMemo），不能在这里现建 JSX。
     * 之前 `Main` 每次渲染都新建 `<Header/> + <View>`，memo 直接失效 ——
     * 一次切换要把 10 多个页面全部重渲染一遍，于是"点完等一大截才动"。
     */
    content: ReactNode
  }) => {
    /*
      挤压式转场（与演示页 ② 一致）：
        · 被挤走的那一页只左移 22%（`PUSH`），不再整屏推走 ——
          侧栏在这一页里，跟着只移 22%，不会甩到屏幕右侧；
        · 新页仍从右侧整屏滑入。
      返回时反向：当前页向右整屏退出，上一页从 -22% 回到 0。
    */
    const PUSH = offset * PUSH_RATIO
    const theme = useTheme()
    const translateX = useMemo(() => {
      if (role === 'outgoing') {
        return progress.interpolate({ inputRange: [0, 1], outputRange: [0, -PUSH] })
      }
      if (role === 'incoming') {
        return progress.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] })
      }
      return role === 'active' ? 0 : offset
    }, [role, offset, progress, PUSH])
    const hidden = role === 'hidden'
    const isMoving = role === 'incoming' || role === 'outgoing'

    return (
      <Animated.View
        collapsable={false}
        pointerEvents={role === 'active' ? 'auto' : 'none'}
        style={[
          styles.pageLayer,
          {
            transform: [{ translateX }],
            opacity: hidden ? 0 : 1,
            zIndex: role === 'incoming' ? 2 : 1,
            // Blocks the translucent page underneath while this one is moving.
            backgroundColor: isMoving ? theme['c-root-background'] : undefined,
          },
        ]}
      >
        {/* Header 在这里建：只有本层真正重渲染时才会新建，其余页面被 memo 跳过 */}
        {isOwnHeaderPage(navId) ? null : <Header navId={navId} />}
        <View collapsable={false} style={styles.pageBody}>
          {content}
        </View>
      </Animated.View>
    )
  }
)

/* 实体页 / 工具页的返回语义见 `./v3BackNav.ts`（顶栏那颗按钮也用它） */

const Main = () => {
  const settingDetailTitle = useSettingDetailTitle()
  const isFullscreenDetail = useHideHomeHeader()
  const { width: windowWidth } = useWindowDimensions()
  /*
    隐藏页向右让出的距离。三层兜底，绝不允许是 0 / NaN：
    一旦为 0，所有页面就会叠在同一个位置（用户反复看到的"界面折叠"）。
  */
  const pageOffset =
    Math.round(windowWidth) ||
    Math.round(Dimensions.get('window').width) ||
    Math.round(Dimensions.get('screen').width) ||
    360
  const screenWidth = pageOffset
  const navStatus = useSettingValue('common.navStatus')
  const splitLeaderboard = useSettingValue('common.splitLeaderboard')
  const homePageScroll = useSettingValue('common.homePageScroll')

  useEffect(() => {
    trackEntityNav(commonState.navActiveId)
  }, [commonState.navActiveId])

  /**
   * 把"当前可见页顺序"注册给返回逻辑：工具页返回时按它向前找最近的实体页，
   * 保证目标在当前页左侧（pager 转场方向才会是"往回"）。
   */
  useEffect(() => {
    setVisibleNavIds(visibleNavs.map((nav) => nav.id))
  }, [visibleNavs])

  useBackHandler(() => {
    const toolPage = getToolPage()
    if (__DEV__) {
      const state = getBackDebugState()
      console.log(
        `[Main.back] ── 入口 toolPage=${toolPage ?? 'null'} nav=${state.current} 是实体页=${isEntityNav(
          state.current
        )} lastEntity=${state.lastEntityNavId} settingDetailTitle=${JSON.stringify(
          commonState.settingDetailTitle
        )} settingDetailActive=${Boolean((global as any).lx.settingDetailActive)} visible=${state.visibleIds.join(
          '|'
        )} screens=[${state.screens}]`
      )
    }

    if (!isHomeOnTop()) {
      if (__DEV__) console.log('[Main.back] 👉 让位（栈顶不是首页）→ false')
      return false
    }

    if (toolPage) {
      // 设置页在覆盖层里也有子页（`settingDetailActive`）：先回设置列表，再关覆盖层
      if (toolPage === 'setting' && (settingDetailTitle || global.lx.settingDetailActive)) {
        if (__DEV__) console.log('[Main.back] 👉 分支1 设置子页退层（覆盖层内）→ true')
        requestSettingDetailBack()
        return true
      }
      if (__DEV__) console.log(`[Main.back] 👉 分支2 关闭工具页覆盖层 ${toolPage} → true`)
      closeToolPage()
      return true
    }

    /*
      兜底（安全方向）：`navActiveId` 若残留工具页 id，先切回实体页，绝不让它直接退出应用。
      工具页正常不会走到这里（它们只在覆盖层里），但历史上确实出现过残留，
      那一刻按返回会直接退出 App —— 宁可多判断一次。
    */
    if (!isEntityNav(commonState.navActiveId)) {
      if (__DEV__) console.log('[Main.back] 👉 分支3 nav 残留工具页 id，兜底回实体页 → true')
      backToEntityNav()
      return true
    }

    if (__DEV__) console.log('[Main.back] 👉 分支4 当前是实体页 → false（交给系统回桌面）')
    return false
  }, 'Main')

  const visibleNavs = useMemo(() => {
    const menus = SIDEBAR_NAV_IDS.filter((id) => {
      if (id === 'nav_plaza_songlist' && !splitLeaderboard) return false
      if (TOOL_NAV_IDS.includes(id)) return false
      return true
    })
      .map((id) => NAV_MENUS.find((menu) => menu.id === id))
      .filter((menu): menu is (typeof NAV_MENUS)[number] => menu !== undefined)
      .filter((menu) => isMenuVisible(menu.id, navStatus))
    return orderNavMenus(menus)
  }, [navStatus, splitLeaderboard])

  const { viewMap, indexMap } = useMemo(() => {
    const viewMap: Partial<Record<NAV_ID_Type, number>> = {}
    const indexMap: NAV_ID_Type[] = []
    visibleNavs.forEach((nav, index) => {
      viewMap[nav.id] = index
      indexMap.push(nav.id)
    })
    const onlineIndex = viewMap.nav_my_playlist
    if (onlineIndex != null) {
      viewMap.nav_tx_playlist = onlineIndex
      viewMap.nav_kg_playlist = onlineIndex
    }
    const driveIndex = viewMap.nav_onedrive
    if (driveIndex != null) viewMap.nav_webdav = driveIndex
    return { viewMap, indexMap }
  }, [visibleNavs])

  const getInitialIndex = () => {
    let idx = viewMap[commonState.navActiveId]
    if (idx == null && visibleNavs.length > 0) idx = 0
    return idx ?? 0
  }

  const menuOpenRef = useRef(false)
  const menuOpenBeforeToolRef = useRef(false)
  /** 本次切换落定后是否要重新展开抽屉（工具页 → 实体页且进入前是展开的） */
  const reopenMenuRef = useRef(false)
  useEffect(() => {
    const handleMenuVisible = (visible: boolean) => {
      menuOpenRef.current = visible
    }
    global.app_event.on('changeMenuVisible', handleMenuVisible)
    return () => {
      global.app_event.off('changeMenuVisible', handleMenuVisible)
    }
  }, [])

  const [activeIndex, setActiveIndex] = useState(getInitialIndex)
  const activeIndexRef = useRef(activeIndex)
  const [transition, setTransition] = useState<NavTransition | null>(null)
  const transitionRef = useRef<NavTransition | null>(null)
  /*
    位移不再由每页自己承担，而是**整块**（侧栏 + 当前页）平移 ——
    见 `homePageTransition.ts`，进度值放在模块里，消费者是 `Content.tsx`
    包住 `DrawerLayoutFixed` 的那一层。
  */
  const progress = homePageTransitionProgress
  /** 手势拖动到的进度（松手时判阈值用） */
  const dragProgressRef = useRef(0)
  const screenWidthRef = useRef(screenWidth)
  screenWidthRef.current = screenWidth

  /** 页码 → 真实 navId（tx/kg 共页、webdav 复用 onedrive 页，规则与改造前一致） */
  const resolveNavId = useCallback(
    (selectedId: NAV_ID_Type): NAV_ID_Type => {
      const onlineNavIds: NAV_ID_Type[] = [
        'nav_love',
        'nav_my_playlist',
        'nav_tx_playlist',
        'nav_kg_playlist',
      ]
      const driveNavIds: NAV_ID_Type[] = ['nav_onedrive', 'nav_webdav']
      const isSamePageAsSelected = viewMap[commonState.navActiveId] === viewMap[selectedId]
      if (selectedId === 'nav_my_playlist') {
        return isSamePageAsSelected && onlineNavIds.includes(commonState.navActiveId)
          ? commonState.navActiveId
          : getLastOnlinePlaylistNavId()
      }
      if (selectedId === 'nav_onedrive') {
        return isSamePageAsSelected && driveNavIds.includes(commonState.navActiveId)
          ? commonState.navActiveId
          : getLastDriveNavId()
      }
      return selectedId
    },
    [viewMap]
  )

  const commit = useCallback(
    (index: number, settle = true) => {
      activeIndexRef.current = index
      transitionRef.current = null
      // Close the pager frame window; the drawer's own window is unaffected.
      drawerProbeTransition(false, { surface: 'pager', to: index })
      setActiveIndex(index)
      setTransition(null)
      /*
        整块已经停在 -W（侧栏滑出屏幕、目标页就在原位），这里把它**归零**：
        目标页此时在宿主坐标里是 +W，宿主归零后它正好落在 0 —— 与上一帧逐像素相同。
        同时通知外部把抽屉状态瞬间落成「关闭」，否则宿主归零会把侧栏一起带回来。
      */
      // 抽屉已在 `goTo` 里（点击瞬间）收起了，这里不再重复
      if (settle) notifyHomePageSettle()
      if (reopenMenuRef.current) {
        reopenMenuRef.current = false
        // 无动画展开：看起来是"一直开着"，而不是"关掉再滑出来"
        notifyHomePageOpenInstant()
      }
      progress.setValue(0)
      global.lx.homePagerIdle = true
      // ── [ABC] 取证（调完删） ──
      const id = indexMap[index]
      if (!id) return
      const targetId = resolveNavId(id)
      if (targetId !== commonState.navActiveId) setNavActiveId(targetId)
    },
    [indexMap, progress, resolveNavId]
  )

  const goTo = useCallback(
    (index: number, animated = true) => {
      const from = activeIndexRef.current
      if (index == null) return
      /*
        ⚠️ 点的就是当前页（索引相同）：不会发生位移，也就没有"落定"这一刻，
        侧栏会一直敞着。这里直接通知收尾 —— **侧栏点完必须自动收起**，
        只是收起的方式仍然跟着整块位移走（动效不变）。
      */
      if (index === from) {
        notifyHomePageSettle()
        return
      }
      Keyboard.dismiss()
      const fromId = indexMap[from]
      const toId = indexMap[index]
      const enteringTool = isEntityNav(fromId) && !isEntityNav(toId)
      const backToEntity = !isEntityNav(fromId) && isEntityNav(toId)
      if (enteringTool) menuOpenBeforeToolRef.current = menuOpenRef.current
      /*
        Open the pager frame window before `notifyHomePageSettle()`: that closes the drawer,
        which opens the drawer's own probe window, and the probe keeps a single window at a
        time -- so the pager's would be dropped and its frame data lost.
      */
      drawerProbeTransition(true, { surface: 'pager', from, to: index })
      notifyHomePageSettle()
      // 标记"这次切换完成后要把抽屉展开"，真正的展开在 `commit` 落定之后执行
      reopenMenuRef.current = backToEntity && menuOpenBeforeToolRef.current

      if (!animated) {
        commit(index)
        return
      }
      global.lx.homePagerIdle = false
      const next: NavTransition = { from, to: index, direction: 1 }
      transitionRef.current = next
      setTransition(next)
    },
    [commit, indexMap]
  )

  const commitRef = useRef(commit)
  commitRef.current = commit

  const goToRef = useRef(goTo)
  goToRef.current = goTo

  useEffect(() => {
    ;(global as any).__homeNavIntent = (id: NAV_ID_Type) => {
      const index = viewMap[id]
      if (index == null) return false
      if (activeIndexRef.current === index) {
        notifyHomePageSettle()
        return true
      }
      goToRef.current(index)
      return true
    }
    return () => {
      ;(global as any).__homeNavIntent = null
    }
  }, [viewMap])

  useEffect(() => {
    if (!transition) return
    progress.setValue(0)
    const anim = Animated.timing(progress, {
      // 进度恒为 0 → 1；方向由每页自己的 `translateX` 插值决定（见 `PageLayer`）
      toValue: 1,
      duration: ANIM_DURATION,
      easing: ANIM_EASING,
      useNativeDriver: true,
    })
    anim.start(({ finished }) => {
      if (finished) {
        commitRef.current(transition.to)
        return
      }
      /*
        ⚠️ 动画被打断（`stop()`）时必须落回一致状态：
        否则 `transition` 一直不为 null、`progress` 停在 1，宿主卡在 -W → 全部折叠。
      */
      if (__DEV__) {
        console.log('[ABC] ⚠ 位移动画被打断，强制回到静止态')
      }
      transitionRef.current = null
      setTransition(null)
      progress.setValue(0)
      global.lx.homePagerIdle = true
    })
    return () => {
      anim.stop()
    }
    // ⚠️ `commit` 不进依赖：它的引用会随 indexMap/viewMap 重建，
    // 一旦进依赖，动画跑一半就被 cleanup 打断。改用 ref 调用。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transition, progress])

  /**
   * 自愈：没有正在进行的切换时，宿主位移必须是 0。
   * 万一上一轮动画被打断、`commit` 没跑成，这个 effect 会把宿主拉回原位，
   * 否则「非当前页 + 宿主」互相抵消 → 全部页面叠在屏幕 0 位。
   */
  useEffect(() => {
    if (transition) return
    progress.stopAnimation()
    progress.setValue(0)
  }, [transition, progress])

  /** 手势切页的前置条件（与改造前 setScrollEnabled 的判据一致） */
  const swipeEnabled =
    !!homePageScroll &&
    !isFullscreenDetail &&
    !settingDetailTitle &&
    commonState.navActiveId !== 'nav_play_history'
  const swipeEnabledRef = useRef(swipeEnabled)
  swipeEnabledRef.current = swipeEnabled

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => {
          if (!swipeEnabledRef.current) return false
          if (transitionRef.current) return false
          // 只认「向左拖」（下一页从右侧进来）；向右拖不接，避免出现自左向右的进入
          if (g.dx > -12) return false
          if (Math.abs(g.dx) <= Math.abs(g.dy) * 1.4) return false
          const from = activeIndexRef.current
          const to = from + 1
          if (to >= indexMap.length) return false
          const next: NavTransition = { from, to, direction: 1 }
          transitionRef.current = next
          dragProgressRef.current = 0
          Keyboard.dismiss()
          global.lx.homePagerIdle = false
          setTransition(next)
          return true
        },
        onPanResponderMove: (_e, g) => {
          const current = transitionRef.current
          if (!current) return
          const width = Math.max(1, screenWidthRef.current)
          const p = Math.min(1, Math.max(0, Math.abs(g.dx) / width))
          dragProgressRef.current = p
          progress.setValue(p)
        },
        onPanResponderRelease: (_e, g) => {
          const current = transitionRef.current
          if (!current) return
          const p = dragProgressRef.current
          const shouldComplete = p > SETTLE_THRESHOLD || Math.abs(g.vx) > 0.35
          Animated.timing(progress, {
            toValue: shouldComplete ? 1 : 0,
            duration: shouldComplete ? ANIM_DURATION * (1 - p) : ANIM_DURATION * p,
            easing: ANIM_EASING,
            // 与主位移动画同一个值，驱动方式必须一致（JS），见上面那条注释
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (shouldComplete && finished) {
              commit(current.to)
              return
            }
            /*
              ⚠️ 取消 / 被打断都必须回到 `progress = 0`（0 = 静止）。
              这里原来写的是 `setValue(1)` —— 宿主会停在 -W，
              所有隐藏页（+W）被抵消到屏幕 0 位，就是"全部界面折叠"。
            */
            transitionRef.current = null
            setTransition(null)
            progress.setValue(0)
            global.lx.homePagerIdle = true
          })
        },
        onPanResponderTerminate: () => {
          const current = transitionRef.current
          if (!current) return
          Animated.timing(progress, {
            toValue: 0,
            duration: ANIM_DURATION,
            easing: ANIM_EASING,
            useNativeDriver: true,
          }).start(() => {
            transitionRef.current = null
            setTransition(null)
            // 同上：静止值是 0，不是 1
            progress.setValue(0)
            global.lx.homePagerIdle = true
          })
        },
      }),
    [indexMap.length, progress, commit]
  )

  /**
   * 外部（抽屉 / 其它页面）改 navActiveId → 切页。
   *
   * ⚠️ 必须挂在 `navActiveIdUpdated` 上：抽屉点击改的是 `commonState.navActiveId`，
   * `viewMap` 不会变。只靠 viewMap 的 effect（下面那个）监听不到，表现就是
   * 「点侧栏完全没反应、页面进不去」。
   */
  useEffect(() => {
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      const index = viewMap[id]
      if (index == null) return
      if (activeIndexRef.current !== index) goTo(index)
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
    }
  }, [viewMap, goTo])

  /** 页面集合本身变了（navStatus / 分榜开关）时把当前页校正到合法位置 */
  useEffect(() => {
    let index = viewMap[commonState.navActiveId]
    if (index == null && visibleNavs.length > 0) {
      index = 0
      if (visibleNavs[0]) setNavActiveId(visibleNavs[0].id)
    }
    if (index == null) return
    if (activeIndexRef.current !== index) goTo(index)
  }, [viewMap, visibleNavs, goTo])

  /** navStatus 变化导致当前页被隐藏 → 落到第一页 */
  useEffect(() => {
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (!keys.includes('common.navStatus')) return
      const isActiveVisible = isMenuVisible(commonState.navActiveId, navStatus)
      if (!isActiveVisible && visibleNavs.length > 0) setNavActiveId(visibleNavs[0].id)
    }
    global.state_event.on('configUpdated', handleConfigUpdated)
    return () => {
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [navStatus, visibleNavs])

  const pageComponents = useMemo(() => {
    const map: Partial<Record<NAV_ID_Type, ReactNode>> = {
      nav_search: <SearchPage />,
      // 插件管理已移出 pager（改由 `navigations.pushToolPageScreen` 栈式进入）
      nav_top: splitLeaderboard ? <LeaderboardPage fixedTab="boards" /> : <LeaderboardPage />,
      nav_plaza_songlist: <LeaderboardPage fixedTab="playlists" />,
      nav_love: (
        <HomePage
          onOpenArtist={(artist) => {
            const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
            if (!componentId) return
            navigations.pushArtistDetailScreen(componentId, {
              id: artist.id,
              mid: artist.mid,
              name: artist.name,
              picUrl: artist.cover,
              source: artist.source,
            })
          }}
          onOpenAlbum={(album) => {
            const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
            if (!componentId) return
            navigations.pushAlbumDetailScreen(componentId, {
              id: album.id,
              name: album.name,
              author: album.artist,
              source: album.source,
            })
          }}
          onOpenMv={(mv) => {
            void openMv(
              {
                platform: mv.source === 'tx' ? 'tx' : mv.source === 'kg' ? 'kg' : 'wy',
                id: String(mv.id),
                songName: mv.name,
                singerName: mv.artist,
              },
              { title: mv.name, artist: mv.artist }
            )
          }}
        />
      ),
      nav_my_playlist: <OnlinePlaylist />,
      nav_onedrive: <OnlineDrive />,
      nav_local_music: <LocalMusicPage />,
    }
    return map
  }, [splitLeaderboard])

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      {/*
        ⚠️ **只挂当前要显示的那一页**（2026-11-03 用户要求，也是上游模型）：
        上游一次只存在一张 screen，切走就销毁。
        我们原来是 `visibleNavs.map` 把所有页面全挂上、靠位置藏在右边 ——
        一旦定位样式出任何问题，就是"所有界面叠在一起"（用户截图）。

        现在：静止时只渲染当前页；切换时同时渲染「移出页 + 移入页」两张，
        落定后立即只剩新页。任何定位失误最多影响两张，不会再糊成一坨。
      */}
      {visibleNavs.map((nav, index) => {
        const role: PageRole = transition
          ? index === transition.from
            ? 'outgoing'
            : index === transition.to
              ? 'incoming'
              : 'hidden'
          : index === activeIndex
            ? 'active'
            : 'hidden'
        return (
          <PageLayer
            key={nav.id}
            navId={nav.id}
            role={role}
            offset={pageOffset}
            progress={progress}
            content={pageComponents[nav.id] ?? null}
          />
        )
      })}
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  // 所有页面都铺满容器，靠 transform 挪到右侧（数值带兜底，见 Main 里的 pageOffset）
  pageLayer: {
    position: 'absolute' as const,
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  pageBody: {
    flex: 1,
  },
})

export default Main
