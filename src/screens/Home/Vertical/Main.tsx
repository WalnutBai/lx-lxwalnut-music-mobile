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
import { backToEntityNav, isEntityNav, trackEntityNav } from './v3BackNav'
import { openMv } from '@/core/mv'
import settingState from '@/store/setting/state'
import OnlinePlaylist from '../Views/OnlinePlaylist'
import { NAV_MENUS, SIDEBAR_NAV_IDS, type NAV_ID_Type } from '@/config/constant.ts'
import { useSettingValue } from '@/store/setting/hook.ts'

import OnlineDrive from '../Views/OnlineDrive'
import XiaoaiSpeaker from '../Views/XiaoaiSpeaker'
import LocalMusic from '../Views/LocalMusic'
import PluginManagePage from '../Views/PluginManage'
import ThemePage from '../Views/Theme'
import DownloadPage from '../Views/Download'
import Header, { isOwnHeaderPage } from './Header'
import { orderNavMenus } from '../sidebarNav'
import { abcLog, homePageTransitionProgress, notifyHomePageSettle } from './homePageTransition'

const hideKeys = ['list.isShowAlbumName'] as Readonly<Array<keyof LX.AppSetting>>

/** 切页动画时长（与播放详情页推入一致：300ms、decelerate） */
const ANIM_DURATION = 300

/** 手指拖动占比超过这个值（或甩得够快）就完成切页，否则回弹 */
const SETTLE_THRESHOLD = 0.25

/** 只记 from / to：**新页永远从右侧进入**，不存在左右两个方向（2026-11-03 用户口径） */
type NavTransition = { from: number; to: number }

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

/**
 * 首页侧栏页面容器。
 *
 * ⚠️ 2026-11-03 用户要求：侧栏点条目切换页面，要用**和播放详情页推入完全一致**的动画：
 * 新页从右侧 100% → 0、旧页只左移 30%（视差）、300ms、`decelerate`。
 *
 * 原来这里是 `react-native-pager-view`（ViewPager2）：它只能整屏整屏地推（旧页走满 -100%），
 * 而且时长 / 插值器不可配、也不暴露 PageTransformer —— 做不出视差。
 * 所以改成自绘：所有页面 `absoluteFill` 叠在一起，用**一个** `progress`（0→1）驱动：
 *   当前页 translateX = 0 → -0.3W
 *   目标页 translateX = ±W → 0
 * 左右滑动则用手势拖动同一个 `progress`（跟手），松手按阈值收尾或回弹。
 *
 * 页序 / 显隐 / 别名（tx/kg 共用一个页、webdav 复用 onedrive 页）等逻辑与改造前逐条一致。
 */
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
const PageLayer = memo(
  ({
    navId,
    role,
    offset,
    content,
  }: {
    navId: NAV_ID_Type
    role: PageRole
    /** 隐藏页向右让出的距离（= 窗口宽度，由 `Main` 传入并带兜底） */
    offset: number
    /**
     * ⚠️ 必须是**稳定引用**（来自 `pageComponents` 的 useMemo），不能在这里现建 JSX。
     * 之前 `Main` 每次渲染都新建 `<Header/> + <View>`，memo 直接失效 ——
     * 一次切换要把 10 多个页面全部重渲染一遍，于是"点完等一大截才动"。
     */
    content: ReactNode
  }) => {
    useEffect(() => {
      if (!__DEV__) return
      console.log('[ABC-PAGE] ▶ mount', navId, '| role =', role)
      return () => {
        if (__DEV__) console.log('[ABC-PAGE] ■ unmount', navId)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const translateX = role === 'incoming' || role === 'hidden' ? offset : 0
    /*
      ⚠️ 除了位移，**没参与本次切换的页面必须彻底不可见**（2026-11-03）。
      只靠 `translateX` 隐藏时，只要位移在某一帧没生效（值没同步、宿主错位、
      首帧布局未定），所有页面就会在 0 位同时画出来 —— 也就是用户看到的
      「切到 C 的瞬间，C/D/E/F 全部糊在一起，然后才只剩 C」。
      `opacity: 0` 是这一层的硬保险：位置错了也看不见。
    */
    const hidden = role === 'hidden'

    useEffect(() => {
      if (!__DEV__) return
      console.log(
        '[ABC-PAGE] ↻',
        navId,
        '| role =',
        role,
        '| translateX =',
        translateX,
        '| opacity =',
        hidden ? 0 : 1
      )
    }, [navId, role, translateX, hidden])

    return (
      <View
        collapsable={false}
        pointerEvents={role === 'active' ? 'auto' : 'none'}
        style={[
          styles.pageLayer,
          {
            transform: [{ translateX }],
            opacity: hidden ? 0 : 1,
            zIndex: role === 'incoming' ? 2 : 1,
          },
        ]}
      >
        {/* Header 在这里建：只有本层真正重渲染时才会新建，其余页面被 memo 跳过 */}
        {isOwnHeaderPage(navId) ? null : <Header navId={navId} />}
        <View collapsable={false} style={styles.pageBody}>
          {content}
        </View>
      </View>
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

  /*
    返回语义（2026-11-03）：
    · 停留在实体页时记录它；
    · 工具页按返回 / 侧滑 → 回到那个实体页（侧边栏状态原样保留）；
    · 实体页按返回 → 返回 false，交给系统（= 回桌面）。
  */
  useEffect(() => {
    trackEntityNav(commonState.navActiveId)
  }, [commonState.navActiveId])

  useBackHandler(() => {
    if (isEntityNav(commonState.navActiveId)) return false // 实体页：交给系统回桌面
    backToEntityNav() // 工具页：回上一个实体页
    return true
  })

  const visibleNavs = useMemo(() => {
    /*
      ⚠️ id 来源 = **静态清单** `SIDEBAR_NAV_IDS`，不再读持久化的 `common.navOrder`。
      `navOrder` 存在盘上、不会被新版本重写，所以"新加的页面"在老设备上永远不出现
      （2026-11-02：`nav_download` 就是这么变成白屏的 —— 抽屉有行、pager 没页）。
      页序仍由 `orderNavMenus` 的分组 + 固定序决定，`navStatus` 继续管显隐。
    */
    const menus = SIDEBAR_NAV_IDS.filter((id) => {
      if (id === 'nav_plaza_songlist' && !splitLeaderboard) return false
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

  /** 动画结束（或无需动画）时把状态落位 */
  const commit = useCallback(
    (index: number) => {
      activeIndexRef.current = index
      transitionRef.current = null
      setActiveIndex(index)
      setTransition(null)
      /*
        整块已经停在 -W（侧栏滑出屏幕、目标页就在原位），这里把它**归零**：
        目标页此时在宿主坐标里是 +W，宿主归零后它正好落在 0 —— 与上一帧逐像素相同。
        同时通知外部把抽屉状态瞬间落成「关闭」，否则宿主归零会把侧栏一起带回来。
      */
      notifyHomePageSettle()
      progress.setValue(0)
      global.lx.homePagerIdle = true
      // ── [ABC] 取证（调完删） ──
      abcLog('⑤ 位移落定', `新页=${indexMap[index]}`)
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
      if (!animated) {
        commit(index)
        return
      }
      global.lx.homePagerIdle = false
      const next: NavTransition = { from, to: index }
      transitionRef.current = next
      // ── [ABC] 取证（调完删） ──
      abcLog('② 收到切页请求', `${indexMap[from] ?? from} => ${indexMap[index] ?? index}`)
      setTransition(next)
    },
    [commit, indexMap]
  )

  /**
   * 位移动画本身。
   *
   * ⚠️ 立即启动，不再等帧（2026-11-03 二改）。
   *
   * 第一版为了"目标页先就绪再滑"包了两层 `requestAnimationFrame`；
   * 但所有页面本来就常驻，切页只是换 role，不需要等任何东西 ——
   * 那两帧（JS 线程忙时会变成上百毫秒）纯粹变成了"点完没反应"的延迟。
   * 现在 `transition` 一落下就起动画。
   */
  const commitRef = useRef(commit)
  commitRef.current = commit

  useEffect(() => {
    if (!transition) return
    progress.setValue(0)
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration: ANIM_DURATION,
      easing: Easing.bezier(0, 0, 0.2, 1),
      /*
        ⚠️ 必须用 JS 驱动（2026-11-03）。
        `useNativeDriver: true` 时这个值由原生持有，动画结束/被打断后再 `setValue(0)`
        不一定落到原生节点 —— 宿主停在 -W 不复位，隐藏页全部抵消到屏幕 0 位（"折叠"）。
        宿主只有一层 transform，JS 驱动足够。
      */
      useNativeDriver: false,
    })
    abcLog('③ 位移动画启动')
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
          const next: NavTransition = { from, to }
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
            easing: Easing.bezier(0, 0, 0.2, 1),
            // 与主位移动画同一个值，驱动方式必须一致（JS），见上面那条注释
            useNativeDriver: false,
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
            easing: Easing.bezier(0, 0, 0.2, 1),
            useNativeDriver: false,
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
      nav_plugin_manage: <PluginManagePage />,
      nav_theme: <ThemePage />,
      nav_download: <DownloadPage />,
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
      nav_xiaoai: <XiaoaiSpeakerPage />,
      nav_local_music: <LocalMusicPage />,
      nav_setting: <SettingPage />,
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
        /*
          ⚠️ 全部常驻挂载（2026-11-03 回退）：
          上一版改成"只挂当前页"，结果每次切页都要卸载旧页 + 重挂目标页
          —— 设置/下载/列表这些都是几百节点的重页面，成本全砸在切换那一瞬间，
          于是掉帧、而且位移跑完目标页还没画完（表现为"界面崩坏、要等一会儿才长出来"）。

          现在：所有页面挂一次、之后切换零成本；位置靠 `left: '100%'`（百分比）
          停在右侧一屏，不再依赖窗口宽度数值，不会再出现"全部叠在一起"。
        */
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
            content={pageComponents[nav.id] ?? null}
          />
        )
      })}
    </View>
  )
}

const styles = createStyle({
  /*
    ⚠️ 这里**不能**有 `overflow: 'hidden'`（2026-11-03 真凶）。

    非当前页都停在 `translateX = +W`（本容器右外侧）。位移由外层宿主
    （`Content.tsx` 包住 DrawerLayoutFixed 的那一层）整体左移完成。
    如果本层也裁一刀，目标页在整个位移过程中都待在容器边界外 → 被裁掉 →
    你看到的就是「空壳滑进来，落定后才出现内容」。

    裁切只由外层宿主负责（那里才是真正的屏幕边界）。
  */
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
