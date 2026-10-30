import { useCallback, useEffect, useRef, useState } from 'react'
import { InteractionManager, StyleSheet, Dimensions, View } from 'react-native'
// import { getWindowSise, onDimensionChange } from '@/utils/tools'
import DrawerNav from './DrawerNav'
import Header from './Header'
import Main from './Main'
import BottomNav from './BottomNav'
import PlayerBar from '@/components/player/PlayerBar'
import { isDockLayout } from './uiLayout'
import MyPage from './MyPage'
import LeaderboardPage from './LeaderboardPage'
import SearchPage from './SearchPage'
import LibraryPage from './LibraryPage'
import HomePage from './HomePage'
import { navigations } from '@/navigation'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useSettingDetailTitle, useHideHomeHeader, useNavActiveId } from '@/store/common/hook'
import { COMPONENT_IDS } from '@/config/constant'
import DrawerLayoutFixed, {
  type DrawerLayoutFixedType,
} from '@/components/common/DrawerLayoutFixed'
import { scaleSizeW } from '@/utils/pixelRatio'
import { LIQUID_GLASS_SOURCE_ID } from '@/components/player/PlayerBar/LiquidGlass'
import LiquidGlass, { isLiquidGlassSupported } from '@/components/player/PlayerBar/LiquidGlass'
import { BottomNavHeightProvider } from '@/context/BottomNavHeightContext'
import { setNavActiveId } from '@/core/common'
import { requestOpenMyList } from '@/core/openMyListRequest'
import commonState from '@/store/common/state'

const MAX_WIDTH = scaleSizeW(300)
/**
 * 首页**整页背景玻璃**的折射源标记（液态玻璃，2026-10-30 队长派单）。
 *
 * 对位下游 LE 的「一层无 children 的整页玻璃压在内容之下」（`call-sites.md:106/123`，
 * LE `:393199-393221`，`homeBackground = {borderRadius:28}`）。
 *
 * 结构约束（两条都必须成立，否则原生静默不画）：
 * 1. 玻璃（本文件 `styles.homeGlass` 那一层）**不能进折射源子树**（`LiquidGlassView.java:334-335`
 *    的 `isAncestorOfSelf` 会直接 return）。所以源标在 `PageContent` 的背景层上
 *    （`components/PageContent.tsx` 的 `glassSourceNativeId`），它是 `children` 的**兄弟分支**；
 * 2. 全树同名 nativeID 只能有一个（`ReactFindViewUtil.findView` 取第一个），
 *    所以 id 由首页显式传入，其他页面不传、也不会出现这层包装（`PageContent` 里是条件渲染）。
 *
 * ⚠️ 与 Dock 胶囊用的 `LIQUID_GLASS_SOURCE_ID`（页面内容）**是两个源**，别合并：
 * 胶囊折射的是身后的内容，整页玻璃折射的是背景图/渐变，混用会录到彼此。
 */
export const HOME_BG_GLASS_SOURCE_ID = 'lx-liquid-glass-home-bg-source'
/** LE `homeBackground.borderRadius = 28`；顶部圆角 10 来自同一处的 `background` 样式 */
const HOME_BG_GLASS_RADIUS = 28
const HOME_BG_GLASS_TOP_RADIUS = 10
// ⚠️ 模块加载即求值：此时 pixelRatio 的 scale 依赖的窗口尺寸可能还没就绪，
// 若为 0/NaN 则抽屉「最大宽度」限制实际会被绕过（回退到屏幕宽）。改这里务必先确认窗口尺寸已就绪。

const Content = ({
  componentId,
  floatingPlayerSlot,
}: {
  componentId: string
  floatingPlayerSlot?: React.ReactNode
}) => {
  const drawer = useRef<DrawerLayoutFixedType>(null)
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
  const settingDetailTitle = useSettingDetailTitle()
  // 有整屏覆盖的子页面（歌单详情等）打开时抽屉必须一起锁死（竖屏详情页是铺满全屏的）：
  // 覆盖层只是 DrawerLayoutFixed 的 children，抽屉在它外面，不锁就能从边缘拉出来，
  // 页面看起来就不独立（歌手详情页是原生推栈的独立屏幕，天然不存在这个问题）。
  const isFullscreenDetail = useHideHomeHeader()
  // 样式四：抽屉整体由双 Dock 替代（判断收敛到 `isDockLayout`，不许各处再写 v4 字面量）
  const uiLayout = useSettingValue('list.uiLayout')
  const useDockShell = isDockLayout(uiLayout)
  // 底栏档位由设置决定，**这里不硬编码**（2026-10-30 用户：参数不许写死）
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  /**
   * 双排同高：两排各自 `onLayout` 上报实测高度，取**较大值**作为两排共同的 `minHeight`。
   * 单一来源 —— 不是 66、不是任何常数；哪一排内容更高就以它为准，另一排补齐到同高。
   */
  const [dockRowHeight, setDockRowHeight] = useState(0)
  const measureDockRow = useCallback((h: number) => {
    setDockRowHeight((prev) => (h > prev ? h : prev))
  }, [])
  const playerRowRef = useRef<View>(null)
  // `bottomNavHeight` 在下方才声明，这里用 ref 转一手，避免在 useCallback 依赖里提前引用（TDZ）
  const navInsetRef = useRef(0)
  const handlePlayerRowLayout = useCallback(
    (e: { nativeEvent: { layout: { height: number; y: number } } }) => {
      const h = Math.round(e.nativeEvent.layout.height)
      const y = Math.round(e.nativeEvent.layout.y)
      measureDockRow(h)
      // debug 实测（只在 __DEV__）：reload 后这一条就能判「定位坐标算错」还是「被别的层压住」，
      // 不用再互相猜。`playerY` 是播放器行的**窗口坐标**，`dockBottom` 应 ≈ 屏高 − navInset。
      if (__DEV__) {
        playerRowRef.current?.measureInWindow((_x, winY, _w, winH) => {
          const screenH = Math.round(Dimensions.get('window').height)
          console.log(
            `[dock] playerY=${Math.round(winY)} playerRowH=${Math.round(winH)} layoutY=${y}` +
              ` rowMinH=${dockRowHeight} dockBottom=${Math.round(winY + winH)}` +
              ` navInset=${navInsetRef.current} screenH=${screenH} fixed=${isFixedBottomPlayer}`
          )
        })
      }
    },
    [measureDockRow, dockRowHeight, isFixedBottomPlayer]
  )
  const handleNavRowLayout = useCallback(
    (e: { nativeEvent: { layout: { height: number } } }) =>
      measureDockRow(Math.round(e.nativeEvent.layout.height)),
    [measureDockRow]
  )
  // 两排等高只在**固定档**成立：固定档两排都在流内，取实测较大值当共同 minHeight。
  // 悬浮档顶排是 `position: absolute`（`PlayerBar:344-345`），不占流内高度，
  // 若还给它 minHeight 就是「凭空顶掉一块」——页面比例异常那条 bug 的根因。
  const dockRowStyle =
    isFixedBottomPlayer && dockRowHeight > 0 ? { minHeight: dockRowHeight } : null
  /**
   * 底排胶囊的**三个值全部与 `PlayerBar` 同源**（只读它的取法，不改 `PlayerBar` 一个字符）：
   * - 底色：`theme['c-content-background']` 解析出 RGB 三元组 → 与 `PlayerBar/index.tsx:213-217` 同一取法；
   * - 不透明度：`theme.bottomPlayerBgOpacity`（`PlayerBar:112`，默认 95）；
   * - 圆角：`theme.bottomPlayerBgRadius`（`PlayerBar:113`，默认 32）。
   */
  const theme = useTheme()
  const playerContentBg = (theme['c-content-background'] as string) || 'rgb(255, 255, 255)'
  const playerBgMatch = playerContentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  const playerBgRgb = playerBgMatch
    ? `${playerBgMatch[1]}, ${playerBgMatch[2]}, ${playerBgMatch[3]}`
    : '255, 255, 255'
  const dockBgOpacity = useSettingValue('theme.bottomPlayerBgOpacity')
  const dockRadius = useSettingValue('theme.bottomPlayerBgRadius') ?? 16
  // 底排玻璃的开关条件与 `PlayerBar` 的 `glassActive` 同源（`PlayerBar/index.tsx:126-129`），
  // 本屏就是首页、`isHome` 恒真，所以只需要「开关 + 系统支持」两项。
  const dockGlassActive =
    useSettingValue('player.liquidGlassEnabled') === true && isLiquidGlassSupported()
  const dockCapsuleColor = {
    // 玻璃开启时底色让位给折射层（与 `PlayerBar:278-282` 同一处理），关闭/不支持时退回 rgba 半透明底
    overflow: dockGlassActive ? ('visible' as const) : ('hidden' as const),
    backgroundColor: dockGlassActive
      ? 'transparent'
      : `rgba(${playerBgRgb}, ${dockBgOpacity / 100})`,
    borderRadius: dockRadius,
  }
  // 整页背景玻璃：与 Dock 胶囊共用同一个开关（`player.liquidGlassEnabled`）。
  // 设备不支持（API 33 以下 / iOS）时整层不渲染——背景仍由 `PageContent` 照常画，不会露空白。
  const homeGlassActive =
    useSettingValue('player.liquidGlassEnabled') === true && isLiquidGlassSupported()
  // 固定样式播放栏开关只服务非 v4 布局（v4 的双 Dock 由 DockMiniPlayer 渲染），此处不再读取。
  const [bottomNavHeight, setBottomNavHeight] = useState(0)
  navInsetRef.current = bottomNavHeight
  // 样式四底栏 tab（home/search/top/library/mine），受控于本组件以便切换页面
  const [v4Tab, setV4Tab] = useState('home')
  /**
   * 首页「更多歌单 / 更多榜单」→ 榜单页的页签投递（一次性）。榜单页在此外壳里常驻，
   * 初始化器接收不到后来的请求，所以用「投递 + 消费后清空」这一对状态。
   */
  const [boardsRequestedTab, setBoardsRequestedTab] = useState<'boards' | 'playlists' | null>(null)
  /**
   * 必须 `useCallback`：这个回调被塞进 `LeaderboardPage`（`memo`，1400+ 行带 FlatList）的 effect 依赖里，
   * 内联箭头每次渲染都是新引用 ⇒ `memo` 浅比较恒不相等 ⇒ 本组件每次渲染都连带重渲染榜单页。
   * 本组件 state 只有 `v4Tab` / `navActiveId` 这一级，所以只是潜在的一帧抖动，能顺手消掉就不留。
   */
  const handleBoardsTabHandled = useCallback(() => setBoardsRequestedTab(null), [])
  // 首页 tab 的双形态：默认 nav_love 显示样式四专属新首页；进入设置等 nav 页时回退旧 Header+Main
  const navActiveId = useNavActiveId()
  const showV4HomePage = v4Tab === 'home' && navActiveId === 'nav_love'

  useEffect(() => {
    // 「我的 → 插件管理」跳进设置容器（单节独占详情）后的返回：
    // 设置侧 goBack 发此事件，这里切回「我的」tab 并还原进入前的 nav 页（复用
    // 设置自身返回所用的 lastNavActiveId 约定，见 Setting/index.tsx）
    const handleSoloBack = () => {
      setV4Tab('mine')
      setNavActiveId(commonState.lastNavActiveId)
    }
    global.app_event.on('settingSoloBack', handleSoloBack)
    return () => {
      global.app_event.off('settingSoloBack', handleSoloBack)
    }
  }, [])

  useEffect(() => {
    const changeVisible = (visible: boolean) => {
      if (visible) {
        drawer.current?.openDrawer()
      } else {
        drawer.current?.closeDrawer()
      }
    }

    global.app_event.on('changeMenuVisible', changeVisible)

    return () => {
      global.app_event.off('changeMenuVisible', changeVisible)
    }
  }, [])

  /*
    ── 抽屉内容：惰性挂载 + 关闭后保活（画布域，2026-10-30）──

    `DrawerLayoutFixed.tsx:387` 是**无条件**调 `renderNavigationView()` 的，也就是说这棵
    菜单树（外加一层全屏真高斯背景）在首页首帧就得跟着挂载、解码图源、建 RenderNode ——
    而绝大多数启动根本不会立刻开抽屉。这里把「什么时候挂」挪到调用方（本文件传进去的
    `renderNavigationView`），首屏先返回 null，等交互空闲再预热挂上。

    三点边界：
    1. **只推迟挂载，不卸载**：预热之后 `navMounted` 永久为 true，关闭抽屉时这棵树继续挂着，
       再开不需要重新 measure/layout。关闭态常驻本身是零成本的，理由见 `DrawerLayoutFixed.tsx:416-426`。
    2. **不碰抽屉文件**：`DrawerLayoutFixed.tsx` 的渲染逻辑与开合动画归「抽屉」，此处只决定传入什么。
    3. **兜底定时器**：`InteractionManager` 在长任务/未结束交互上可能迟迟不回调，不能让用户开出空白抽屉，
       到点（500ms）直接挂。
  */
  const [navMounted, setNavMounted] = useState(false)
  useEffect(() => {
    const interaction = InteractionManager.runAfterInteractions(() => {
      setNavMounted(true)
    })
    const timer = setTimeout(() => {
      setNavMounted(true)
    }, 500)
    return () => {
      interaction.cancel()
      clearTimeout(timer)
    }
  }, [])
  const navigationView = useCallback(() => (navMounted ? <DrawerNav /> : null), [navMounted])
  // console.log('render drawer content')

  // ── 样式四：抽屉整体不挂载，改为双 Dock ──
  // 侧边栏（DrawerLayoutFixed + DrawerNav + 边缘手势）在本分支完全不存在；
  // 顶栏汉堡按钮触发的 changeMenuVisible 事件因 drawer ref 为空而自然失效。
  // 布局：Header + Main（flex 收缩，内容整体上移）+ [双 Dock：迷你播放器行 + 导航行]。
  // ⚠️ 2026-10-30（管理员拍板）：v4 下**不再挂 PlayerBar**（流内位与悬浮槽都不挂），
  //    双 Dock 的播放行由 DockMiniPlayer 渲染，两套同时在屏幕上就是层序 bug。
  //    非 v4 布局仍然是 PlayerBar 的固定/悬浮两态，一行未动。
  // 整屏覆盖的子页面（歌单详情等）打开时与顶栏同步隐藏底栏，让详情铺满全屏。
  if (useDockShell) {
    const navInset = isFullscreenDetail ? 0 : bottomNavHeight
    return (
      <BottomNavHeightProvider value={navInset}>
        {/* 2026-10-30 重写：`dockVariant` 的档位 context 已随文件一起删除——
            底栏档位现在完全由设置 `player.isFixedBottomPlayer` 决定，没有第二处判断。 */}
        <View style={styles.v4Container}>
          {/* 整页背景玻璃（无 children 的纯装饰层）：垫在**页面内容之下**，
                    内容不透明处看不见它，只在内容留白 / 滚动区域透出来——这正是 LE 的层序
                    （玻璃在内容之下，`call-sites.md:106`）。
                    它必须与 `v4Source` 互为兄弟：一旦进了源子树，原生 `isAncestorOfSelf` 会直接不画。 */}
          {homeGlassActive ? (
            <LiquidGlass
              enabled
              radius={HOME_BG_GLASS_RADIUS}
              sourceNativeId={HOME_BG_GLASS_SOURCE_ID}
              style={styles.homeGlass}
            />
          ) : null}
          {/* 折射源（液态玻璃）：只包**页面内容**。
                    native 侧按 nativeID 全树查找，把源整棵子树录进 RenderNode 逐帧采样
                    （`android/.../liquidglass/LiquidGlassView.java:335-352`）；玻璃层若处在这棵子树里
                    就会录到自己（`isAncestorOfSelf` 兜底只能不画）。所以下方 `DockHost` 必须留在本 View **外面**，
                    与它互为兄弟——这与非 Dock 分支里 `DrawerLayoutFixed` 的写法一致（`Content.tsx:281` 那处）。
                    `collapsable={false}` 显式给：单子节点时 RN 会把这层 View 折叠掉，nativeID 随之丢失。 */}
          <View style={styles.v4Source} nativeID={LIQUID_GLASS_SOURCE_ID} collapsable={false}>
            {/* 「我的」是样式四专属的全新整页（含自己的状态栏留白），不套共用顶栏。
              齿轮按钮：切回主页 tab 并把 nav 页指向设置（复用 Main 内的设置页） */}
            {v4Tab === 'mine' ? (
              <MyPage
                onOpenSettings={() => {
                  setNavActiveId('nav_setting')
                  setV4Tab('home')
                }}
                onOpenPlaylist={(listId) => {
                  // 歌单详情跳转（收藏卡片 / 歌单管理列表共用）：进入该歌单的音乐视图。
                  // 链路对齐侧边栏子菜单 handleSelect：写请求 → 切 nav_love → 发 openMyList。
                  // 请求经 openMyListRequest 传递（nav_love 页 rAF 后才挂载，事件可能丢），
                  // NewListUI 挂载时消费；已挂载时由事件立即消费。
                  requestOpenMyList(listId)
                  setNavActiveId('nav_love')
                  setV4Tab('home')
                  global.app_event.openMyList(listId)
                }}
                /* 在线卡片（每日推荐 / 云盘 / 猜你喜欢）的跳转出口：与上面两个回调同一套动作
                         （切 nav 页 + 回首页 tab），只是目标 nav id 由页面给。
                         跳转意图已由页面先 `setJumpIntent` 写入，平台页挂载时消费（`core/jumpIntent.ts:16-21`）。 */
                onOpenNav={(navId) => {
                  setNavActiveId(navId as never)
                  setV4Tab('home')
                }}
              />
            ) : v4Tab === 'top' ? (
              /* 样式四专属排行榜新 UI（2026-10-03）：不走 nav_top 旧页 */
              <LeaderboardPage
                requestedTab={boardsRequestedTab ?? undefined}
                onRequestedTabHandled={handleBoardsTabHandled}
              />
            ) : v4Tab === 'search' ? (
              /* 样式四专属搜索新 UI（2026-10-03）：不走 nav_search 旧页 */
              <SearchPage />
            ) : v4Tab === 'library' ? (
              /* 样式四专属乐库页（2026-10-03）：5 张功能卡片（本地音乐/WebDAV/OneDrive/小爱协同/Web播放器） */
              <LibraryPage />
            ) : showV4HomePage ? (
              /* 样式四专属首页（2026-10-03 雏形）：每日推荐卡 + 推荐歌单/随机歌单占位 + 平台歌单（免 CK） */
              <HomePage
                /* 首页的下钻与顶栏动作全部在这里接线（D-7 / D-3）。回调签名在 `HomePage.tsx` 的 Props 里，
                       这里只做「页面 → 既有导航」的透传，不改任何语义。
                       `source` 必须带上：`ArtistDetail/index.tsx:47-48` 按 source 取句柄（tx 用 mid）。
                       专辑同理 —— `AlbumDetail/index.tsx:78` 是 `source === 'tx' ? mid : id`，而新专辑区只有网易。 */
                onOpenArtist={(artist) =>
                  navigations.pushArtistDetailScreen(componentId, {
                    id: artist.id,
                    mid: artist.mid,
                    name: artist.name,
                    picUrl: artist.cover,
                    source: artist.source,
                  })
                }
                onOpenAlbum={(album) =>
                  navigations.pushAlbumDetailScreen(componentId, {
                    id: album.id,
                    name: album.name,
                    author: album.artist,
                    source: album.source,
                  })
                }
                /* 榜单卡 / 「更多榜单」「更多歌单」：切到样式四的榜单 tab（同一 Dock 外壳内，不压栈），
                       并把目标页签投递给榜单页 —— 下游就是「更多歌单 → 歌单页签」「更多榜单 → 榜单页签」。 */
                onOpenBoards={(tab) => {
                  setBoardsRequestedTab(tab)
                  setV4Tab('top')
                }}
                onOpenAnalytics={() => navigations.pushPlayStatsScreen(componentId)}
                onOpenDownloads={() => navigations.pushDownloadManagerScreen(componentId)}
                onOpenSettings={() => {
                  setNavActiveId('nav_setting')
                  setV4Tab('home')
                }}
              />
            ) : (
              <Header />
            )}
            {v4Tab === 'mine' ||
            v4Tab === 'top' ||
            v4Tab === 'search' ||
            v4Tab === 'library' ||
            showV4HomePage ? null : (
              <Main />
            )}
          </View>
          {isFullscreenDetail ? null : (
            /* 双排底栏（Dock 域，2026-10-30 重写后）：顶排 = 真 `PlayerBar`（固定档）或悬浮槽（悬浮档，absolute）；
               底排 = `BottomNav`，外面套玻璃胶囊 + 内层裁切容器（`dockCapsuleClip`，`:392-397`）。
               **高度链路（真实，别再删）**：`BottomNav.onHeightChange`（`:366`）→ `setBottomNavHeight` → `navInset`（`:216`）
               → `BottomNavHeightProvider`（`:218`）→ `PlayerBar:104` 取值 → `PlayerBar:265` `bottom: … + bottomNavInset`。
               删掉这个上报，悬浮播放器就压在导航胶囊上；两排等高只在固定档成立（`dockRowStyle`，`:95-96`）。 */
            <>
              <View
                ref={playerRowRef}
                style={[styles.dockRow, dockRowStyle]}
                onLayout={handlePlayerRowLayout}
              >
                {isFixedBottomPlayer ? (
                  <PlayerBar componentId={componentId} isHome />
                ) : (
                  floatingPlayerSlot
                )}
              </View>
              <View style={styles.dockBarHost}>
                <View
                  style={[styles.dockCapsule, dockRowStyle, dockCapsuleColor]}
                  onLayout={handleNavRowLayout}
                >
                  {/* 玻璃层必须是胶囊的**首个子节点**（垫在最底层），照 `PlayerBar/index.tsx:291-292`；
                      不传 `sourceNativeId` ⇒ 用默认那枚 `LIQUID_GLASS_SOURCE_ID`，与 `PlayerBar` 同一个源，
                      不新造第二个 id（新造会触发「同屏多份同 id」）。 */}
                  {dockGlassActive ? <LiquidGlass enabled radius={dockRadius} /> : null}
                  {/* 内层裁切容器：外层胶囊在玻璃开启时 `overflow: visible`（给 28dp 投影留白），
                      导航行是满铺内容，放开裁切就会露出直角矩形（用户截图「不是圆的，是截断的」）。
                      两层各管一件事：外层放投影、内层管圆角与裁切，圆角与胶囊同值。 */}
                  <View style={[styles.dockCapsuleClip, { borderRadius: dockRadius }]}>
                    <BottomNav
                      activeKey={v4Tab}
                      onSelect={(key) => {
                        setV4Tab(key)
                        // 各 tab 对应的页面切换：
                        // - 首页 → nav_love（nav 体系没有「首页」id，主页默认页 = nav_love，与 common/state 初始值一致）
                        // - 搜索/榜单 → 样式四专属新页（不切 nav，见 v4Tab === 'search' / 'top' 分支）
                        if (key === 'home') setNavActiveId('nav_love')
                      }}
                      /* ⚠️ 必须传：`navInset = bottomNavHeight`（`:212`）→ `BottomNavHeightProvider`（`:214`）
                         → `PlayerBar:104` 的 `useBottomNavHeight()` → `PlayerBar:265` `bottom: … + bottomNavInset`。
                         不传则值为 0，悬浮播放器就压在导航胶囊上。 */
                      onHeightChange={setBottomNavHeight}
                    />
                  </View>
                </View>
              </View>
            </>
          )}
        </View>
      </BottomNavHeightProvider>
    )
  }

  return (
    <DrawerLayoutFixed
      ref={drawer}
      widthPercentage={0.7}
      widthPercentageMax={MAX_WIDTH}
      visibleNavNames={[COMPONENT_IDS.home]}
      // drawerWidth={width}
      drawerPosition={drawerLayoutPosition}
      drawerLockMode={settingDetailTitle || isFullscreenDetail ? 'locked-closed' : undefined}
      renderNavigationView={navigationView}
      // 折射源：只含内容（含 Header/Main），抽屉与悬浮播放栏都在源之外
      sourceNativeId={LIQUID_GLASS_SOURCE_ID}
      overlayContent={floatingPlayerSlot}
    >
      <Header />
      <Main />
      {/* <View style={styles.container}>
      </View> */}
    </DrawerLayoutFixed>
  )
}

// const styles = createStyle({
//   container: {
//     flex: 1,
//   },
// })

const styles = {
  /** 双排底栏的一排：宽度撑满、内容垂直居中；高度由渲染处的 `dockRowStyle`（实测 `minHeight`）统一给 */
  dockRow: {
    width: '100%' as const,
    justifyContent: 'center' as const,
    // ⚠️ 层序只能用 `zIndex`，**绝不加 elevation**（`PlayerBar/index.tsx:352-357` 记过这个坑：
    // Android 的 elevation 是 RenderNode 的 Z 值，会在合成阶段抬到所有兄弟之上，zIndex 压不住）。
    // 底栏被挪进 `v4Container > dockRow` 两层后祖先都没有 zIndex，就退回了默认绘制顺序，
    // 半透明的设置卡片会把播放器行「透」出来（用户截图：两行字叠在一起）。
    zIndex: 50,
  },
  /** 底排宿主：左右留白照抄 `PlayerBar` 的 `paddingHorizontal: 10` / `paddingTop: 4`（`:349` / `:351`） */
  dockBarHost: {
    paddingHorizontal: 10,
    paddingTop: 4,
    // 同 `dockRow`：只给 zIndex，不给 elevation
    zIndex: 50,
  },
  /**
   * 底排胶囊：内距与阴影**逐值照抄** `PlayerBar/index.tsx:366-375` 的 `styles.capsule`
   * （`paddingVertical 10` / `paddingLeft 12` / `paddingRight 12` / 阴影 0,2,0.25,6）。
   * 底色与圆角不写在这里，由 `dockCapsuleColor` 运行时给（与设置同源）。
   */
  dockCapsule: {
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 12,
    overflow: 'hidden' as const,
    shadowColor: 'rgba(0, 0, 0, 0.15)',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  /**
   * 底排胶囊的**内层裁切容器**：外层在玻璃开启时必须 `overflow: visible`（放投影），
   * 而导航行是满铺内容 ⇒ 由这一层用 `overflow: hidden` + 同一圆角把直角裁掉。
   * 「截断」那个 bug 的根因就是这里缺了一层（外层放投影 ≠ 外层不裁内容）。
   */
  dockCapsuleClip: {
    overflow: 'hidden' as const,
  },
  // 样式四容器：relative 让悬浮播放栏的 absolute bottom:0 以本容器为定位基准
  v4Container: {
    flex: 1,
    position: 'relative' as const,
  },
  /**
   * 折射源：撑满容器（浮层档 Dock 压在它上面，玻璃采样区落在源矩形内）。
   *
   * ⚠️ 不要给这层加 overflow / transform / opacity：native 侧是直接 `source.draw(canvas)`
   * 录这棵子树，裁剪与不透明度会一起被录进去，玻璃里看到的就是被裁过的内容。
   */
  v4Source: {
    flex: 1,
  },
  /**
   * 整页背景玻璃的形状：LE `background = absoluteFillObject + {bottom:0, 顶部圆角 10}`
   * ＋ `homeBackground = {borderRadius:28}`（call-sites：`:393333-393341`）。
   * **不带 children**，尺寸只由 absoluteFill 决定；`overflow: visible` 让原生那圈 28dp 外投影
   * 画得出边界（与 Dock 胶囊的 `pillWrap` 同一个理由）。
   */
  homeGlass: {
    ...StyleSheet.absoluteFillObject,
    bottom: 0,
    borderTopLeftRadius: HOME_BG_GLASS_TOP_RADIUS,
    borderTopRightRadius: HOME_BG_GLASS_TOP_RADIUS,
    borderRadius: HOME_BG_GLASS_RADIUS,
    overflow: 'visible' as const,
  },
}

export default Content
