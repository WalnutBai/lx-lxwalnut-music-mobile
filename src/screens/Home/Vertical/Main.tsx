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

/**
 * 转场曲线：**与播放详情页的 `decelerate` 完全一致**（2026-11-05）。
 *
 * 播放详情页走的是 RNN 的 `interpolation: 'decelerate'`，在 Android 上就是
 * `DecelerateInterpolator(1.0)`，即 `1 - (1-t)^2` —— RN 里对应的就是 `Easing.out(Easing.quad)`。
 *
 * ⚠️ 之前用的是 `Easing.bezier(0, 0, 0.2, 1)`（Material standard），
 * 它在 t=0.2 时就跑完 50% 的距离，而 outQuad 同刻只有 36%：
 * 这就是用户说的「转场特别快、不如播放详情页优雅」的真实来源。曲线别再改回去。
 */
const ANIM_EASING = Easing.out(Easing.quad)

/** 手指拖动占比超过这个值（或甩得够快）就完成切页，否则回弹 */
const SETTLE_THRESHOLD = 0.25

/** 只记 from / to：**新页永远从右侧进入**，不存在左右两个方向（2026-11-03 用户口径） */
/**
 * `direction`：整块位移的方向。
 * 1 = 向左（前进：旧页被推走、新页从右侧进来）
 * −1 = 向右（返回：旧页从左侧退回来、新页从左侧退出）
 *
 * ⚠️ 2026-11-03：之前**所有**切页都固定 0 → 1（向左），所以从工具页返回实体页时
 * 画面仍然"从右边冒出来"，与用户要的"一左一右对挤"相反。
 */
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
/**
 * 退出页被推走的距离比例。
 *
 * ⚠️ 2026-11-05 用户给了准确口径：要的是**播放详情页那种「覆盖 + 挤压」**，
 * 不是两页并排各推一屏的「挤压」。
 *
 * 播放详情页（`navigation.ts` 的 `content.exit`）是：
 *   底页 `0 → -0.3W`（只退三成，做视差）
 *   新页 `+W → 0`   （整块盖上来，压在上面）
 *
 * 所以这里必须是 **0.3**：旧页只退三成、露在左边当底，新页整幅盖住右边。
 *
 * ⚠️ 改回 0.3 的前提是转场中的页面要铺一层不透明底色：
 * 主题背景图是整屏一份、挂在所有页面之下，不铺就会在重叠区两层穿透（见下面那段注释）。
 */
const PUSH_RATIO = 0.3

/**
 * ⚠️ 覆盖式转场的「挡底层」（2026-11-05）：主题背景图是**整屏一份**、挂在所有页面之下
 * （`Home/index.tsx` 里那个唯一的 `PageContent`），每个 pager 页自己是透明的。
 * 不挡住，两页就会在重叠区互相穿透 —— 实测截图里「本地音乐」和「首页」两个标题叠在一起。
 *
 * 挡法就是给**转场中的页面**铺一层 `c-root-background`：它正是 `PageContent` 打底用的色，
 * 铺上去与底层同色，零额外节点、零裁剪。静止的那一页不铺，壁纸照常透出来。
 *
 * ⚠️ 不要退回「背景副本 + 反向平移 + overflow 裁剪」那一版：那版给 12 个页面都挂了裁剪层、
 * 又在滑入页里跑第二个 Animated 节点，用户实测「不管快慢都很卡」。卡就出在这两样上。
 */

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
      转场位移（2026-11-03）：按**相对索引**停放，切页时只有页面自己动，宿主与侧栏不动。
        静止：当前页 0；左边的页 -W；右边的页 +W
        前进：outgoing 0 → -W，incoming +W → 0
        返回：outgoing 0 → +W，incoming -W → 0
      起点/终点与静止位置完全吻合，落定那一帧不跳。
    */
    /*
      挤压式转场（与演示页 ② 一致）：
        · 被挤走的那一页只左移 22%（`PUSH`），不再整屏推走 ——
          侧栏在这一页里，跟着只移 22%，不会甩到屏幕右侧；
        · 新页仍从右侧整屏滑入。
      返回时反向：当前页向右整屏退出，上一页从 -22% 回到 0。
    */
    const PUSH = offset * PUSH_RATIO
    const theme = useTheme()
    /*
      ⚠️ **方向不区分左右，统一「新页从右进、旧页往左退」**（2026-11-03 用户要求）：
      之前按索引判断方向，往左侧切页时新页会从屏幕左边滑进来 —— 用户在搜索页切回首页时看到的
      "从左往右"，就是那条分支。现在不管目标索引更大还是更小，位移公式都一样：

        非当前页：一律停右侧一屏（`+W`）
        退出页  ：0 → -22%（被挤走）
        进入页  ：+W → 0（始终从右边来）

      静止位置与动画起点完全一致（都停在 `+W`），所以任何方向切换都不会跳。
    */
    const translateX = useMemo(() => {
      if (role === 'outgoing') {
        return progress.interpolate({ inputRange: [0, 1], outputRange: [0, -PUSH] })
      }
      if (role === 'incoming') {
        return progress.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] })
      }
      return role === 'active' ? 0 : offset
    }, [role, offset, progress, PUSH])
    /*
      ⚠️ 除了位移，**没参与本次切换的页面必须彻底不可见**（2026-11-03）。
      只靠 `translateX` 隐藏时，只要位移在某一帧没生效（值没同步、宿主错位、
      首帧布局未定），所有页面就会在 0 位同时画出来 —— 也就是用户看到的
      「切到 C 的瞬间，C/D/E/F 全部糊在一起，然后才只剩 C」。
      `opacity: 0` 是这一层的硬保险：位置错了也看不见。
    */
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

  /*
    返回语义（2026-11-03）：
    · 停留在实体页时记录它；
    · 工具页按返回 / 侧滑 → 回到那个实体页（侧边栏状态原样保留）；
    · 实体页按返回 → 返回 false，交给系统（= 回桌面）。
  */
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
    /*
      返回键 / 系统侧滑的统一入口（2026-11-03 加日志，排查"侧滑偶尔失效/直接退出 App"）。

      每次触发都打印：覆盖层当前是哪一页、nav 认为当前是哪一页、上一个实体页是谁。
      三种失效形态可直接区分：
        · 没有 `[v3Back] 触发`         → 订阅根本没被调到（看 `[BackHandler]` 那几条）
        · toolPage=null 且 current 是实体页 → 覆盖层已关，返回走"退出应用"（正常）
        · toolPage=null 但界面明显还停在工具页 → 状态不同步，就是这次的 bug
    */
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

    /*
      ⚠️ 上面还有 RNN screen（播放详情 / 歌单详情 / 调试面板…）时，返回键**不该由首页处理**
      （2026-11-03 用户报「播放详情页返回，结果把首页切到了云盘」）：
      那一刻 Home 仍挂在下面、handler 仍然注册着，原生把这一下也派发给了它，
      于是它照自己的逻辑切了页（`backToEntityNav`）。屏栈深度 > 1 一律让位。
    */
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
    /*
      ⚠️ id 来源 = **静态清单** `SIDEBAR_NAV_IDS`，不再读持久化的 `common.navOrder`。
      `navOrder` 存在盘上、不会被新版本重写，所以"新加的页面"在老设备上永远不出现
      （2026-11-02：`nav_download` 就是这么变成白屏的 —— 抽屉有行、pager 没页）。
      页序仍由 `orderNavMenus` 的分组 + 固定序决定，`navStatus` 继续管显隐。
    */
    const menus = SIDEBAR_NAV_IDS.filter((id) => {
      if (id === 'nav_plaza_songlist' && !splitLeaderboard) return false
      /*
        ⚠️ 工具页**不再占 pager 一页**（2026-11-03 根因修复）：
        它们现在只存在于覆盖层（`ToolOverlay`）。之前两边都留了一套，
        于是"从抽屉点进去"和"nav 恢复到工具页"会走进两个不同的实例，
        返回行为也就跟着时好时坏 —— 这才是反复出现"侧边栏回不去"的根因。
      */
      if (TOOL_NAV_IDS.includes(id)) return false
      // 工具页仍留在 pager 里（screen 方案与现有页面不兼容，已回滚 2026-11-03）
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

  /*
    抽屉开关状态（2026-11-03）：用来实现「进入工具页收起、返回实体页再展开」。
    `changeMenuVisible` 是单向事件（没有可读的状态），所以这里自己听一份。
  */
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

  /**
   * 动画结束（或无需动画）时把状态落位。
   *
   * `settle`：是否把抽屉状态落成「关闭」。
   * 前进（整块左移一屏、侧栏被推出屏幕）必须 settle，否则宿主归零会把侧栏带回来；
   * 返回时**不能** settle —— 侧栏本来就没被推出，一关就会闪（2026-11-03 用户：
   * 「返回时侧栏突然出现在最右边又自己关掉」）。
   */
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
      /*
        ⚠️ 返回工具页时「恢复抽屉」必须放在**这里**（2026-11-03）：
        之前是 `goTo` 里 `setTimeout(60ms)` 展开，但动画结束时 `commit` 又会 settle 一次，
        刚展开的抽屉立刻被关掉 —— 用户看到的就是"展开了但马上关"。
        现在放在落定之后执行，顺序不会被覆盖。
      */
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
      /*
        抽屉的「进入收起 / 返回恢复」（2026-11-03）：
        · 实体页 → 工具页：记下**进入前抽屉是否是开的**，然后收起；
        · 工具页 → 实体页：若进入前是开的，返回后重新展开 —— 用户要求
          「回到实体界面时，应该还是那个已经展开侧边栏的样子」。
        现在宿主不参与位移，抽屉不再"被推出去"，所以可以立即收、返回时再开回来。
      */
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

  /*
    Nav intent bridge (2026-11-05).

    Measured on device: tap -> goTo entry was 146-179ms, while goTo entry -> animation
    start is 0.5-2.7ms. The whole delay sits inside `setNavActiveId`, because it
    broadcasts `navActiveIdUpdated` synchronously and every `useNavActiveId` subscriber
    re-renders before our listener runs -- and the animation only starts from an effect,
    after that render commits.

    So the drawer now asks for the transition first and broadcasts afterwards: the
    transition is committed a few ms after the tap, `setNavActiveId` lands in `commit`
    once the transition has settled. Returns true when the index was known and the
    switch was accepted, so the caller can fall back to `setNavActiveId` for pages
    outside this pager.
  */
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
      /*
        ⚠️ 改回**原生驱动**（2026-11-03 第三改，修「点击后要等零点几秒才开始动」）。
        当初改成 JS 驱动，是因为 `progress` 那时还驱动**宿主整块位移**，
        原生持有后 `setValue(0)` 不落实、页面全折叠。
        现在宿主位移已删（`Content` 里是空对象），`progress` 只驱动每个页面自己的 `translateX`，
        原生驱动安全，而且动画在原生线程启动，不用等 JS 线程忙完 —— 那零点几秒的延迟就是它。
      */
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
            progress={progress}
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
