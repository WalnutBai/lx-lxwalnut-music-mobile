import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  FlatList,
  Modal,
  PanResponder,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
  type ListRenderItem,
} from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useMyList } from '@/store/list/hook'
import { useSettingValue } from '@/store/setting/hook'
import {
  usePlatformAccount,
  type PlatformAccountView,
  type PlatformCookieStatus,
} from '@/core/platformAccount'
import { getListMusics } from '@/core/list'
import { LIST_IDS } from '@/config/constant'
import { createStyle } from '@/utils/tools'
import { useLikedCount, useWyUid } from '@/store/user/hook'
import { useHomeTopBarActions } from '@/store/setting/hook'
import { setJumpIntent, type JumpIntent } from '@/core/jumpIntent'
import { startWyHeartbeat } from '@/screens/Home/Views/MyPlaylist/heartbeat'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import StatusBar from '@/components/common/StatusBar'
import commonState from '@/store/common/state'
import { navigations } from '@/navigation'
import SonglistDetail from '@/screens/SonglistDetail'
import {
  usePlaylistManage,
  useMineListRows,
  PlaylistTabs,
  MineListRowItem,
  PlaylistTools,
  type MineListRow,
} from './PlaylistManage'
import {
  usePlatformUserData,
  MY_PAGE_SOURCES,
  type MyPageSource,
  type OnlinePlaylistInfo,
} from './platformUserData'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import DrawerMenuButton from './DrawerMenuButton'
import { MINE } from '@/theme/sectionMetrics'

/** 各平台 CK 状态文案（与在线列表切换卡片同一套措辞） */
const STATUS_TEXT: Record<PlatformCookieStatus, string> = {
  loggedOut: '未登录',
  unchecked: 'Cookie待检查',
  checking: '正在检查Cookie…',
  valid: 'Cookie有效',
  expired: 'Cookie已过期',
  error: 'Cookie检查失败',
}
/** 本地用户选项的固定小标题（本地无 CK 概念，按用户要求显示固定文字） */
/**
 * 在线卡片宽度比例取自 `sectionMetrics.MINE.quickCard.widthRatio`（下游 `fillParentMaxWidth(0.46f)`，
 * `OnlineMineScreen.kt:2304/2312/2325/2336`）—— **同一事实只留一个判断点**，
 * 本文件不再定义第二份 0.46。
 */
const LOCAL_SUBTITLE = 'Ciallo'

/** 会话级缓存：收藏歌曲数跨挂载保留，重复进入「我的」页数据未变则零更新（固定缓存模式） */
let loveCountCache: number | null = null

/** 会话级缓存：试听列表歌曲数（同上） */
let auditionCountCache: number | null = null

/** 会话级缓存：当前选中的用户来源跨挂载保留。
 * 「我的」页随底部 Tab 切换会卸载重挂，source 存局部 state 会重置回本地用户（用户切了平台却被重置的根因） */
let sourceCache: MyPageSource = 'local'

/**
 * 样式四专属「我的」页面（2026-10-03）。
 *
 * 仅在样式四底栏的「我的」入口进入（见 Content.tsx v4 分支的 tab 切换），其它样式不受影响。
 * 结构（按用户 2026-10-03 定义）：
 * 1. 顶部本地用户卡片：不显示登录状态，只显示收藏歌曲数 + 本地歌单数（不含收藏/试听两个内置列表）
 * 2. 「我的音乐」区块：左「我的收藏」卡片，右「试听列表」卡片（打开本地试听列表）
 *    顶部标题栏图标组（2026-10-30 改为设置驱动）：顺序与显隐读 `home.topBarActionOrder` /
 *    `home.hiddenTopBarActions`（与首页共用同一组键，下游 `OnlineMineScreen.kt:1880-1888`）。
 *    上游仅 analytics / download / settings 三个有真实页面，random / ai / source 不渲染。
 */
export default memo(
  ({
    onOpenSettings,
    onOpenPlaylist,
    onOpenNav,
  }: {
    onOpenSettings: () => void
    onOpenPlaylist: (listId: string) => void
    /**
     * 在线卡片的跳转出口（2026-10-30 补在线卡片用）：把「切到某个 nav 页 + 回首页 tab」
     * 这一套动作参数化，与 `onOpenSettings` 完全相同，只是目标 nav id 由调用方给。
     * `Content.tsx` 侧是纯透传（`setNavActiveId(id)` + `setV4Tab('home')`），不改任何语义。
     */
    onOpenNav?: (navId: string) => void
  }) => {
    const theme = useTheme()
    const t = useI18n()
    const statusBarHeight = useStatusbarHeight()
    // allList = [试听(内置), 收藏(内置), ...用户自建歌单]，歌单数不含收藏和试听
    const allLists = useMyList()
    const playlistCount = Math.max(allLists.length - 2, 0)
    // 收藏歌曲数（love 列表歌曲总数），随收藏变动刷新；挂载即从缓存取值，首帧就有数
    const [loveCount, setLoveCount] = useState(() => loveCountCache ?? 0)
    // 试听列表歌曲数（「我的音乐」第二张卡 = 试听列表入口），挂载即从缓存取值
    const [auditionCount, setAuditionCount] = useState(() => auditionCountCache ?? 0)

    // 当前用户来源：本地 或 已登录的平台用户（点击用户卡片展开平台切换面板，2026-10-03）
    // 初始值取会话级缓存：切 Tab 回来保持上次选中的平台用户，不重置回本地
    const [source, setSourceState] = useState<MyPageSource>(() => sourceCache)
    const setSource = (id: MyPageSource) => {
      sourceCache = id
      setSourceState(id)
    }
    const [platformSheetOpen, setPlatformSheetOpen] = useState(false)
    const platformData = usePlatformUserData(source)
    // 三个平台的 CK 状态/资料（hook 纯响应式读缓存，不发请求）：卡片与展开选项的小标题共用
    const wyCookie = useSettingValue('common.wy_cookie')
    const wyUid = useWyUid()
    // 顶栏动作顺序/显隐（数据域已落地：store/setting/hook.ts 的 useHomeTopBarActions）
    const { visible: topBarActions } = useHomeTopBarActions()
    const txCookie = useSettingValue('common.tx_cookie')
    const kgCookie = useSettingValue('common.kg_cookie')
    const wyAccount = usePlatformAccount('wy', wyCookie)
    const txAccount = usePlatformAccount('tx', txCookie)
    const kgAccount = usePlatformAccount('kg', kgCookie)
    const accountMap: Record<Exclude<MyPageSource, 'local'>, PlatformAccountView> = {
      wy: wyAccount,
      tx: txAccount,
      kg: kgAccount,
    }
    const activeAccount = source === 'local' ? null : accountMap[source]

    // 卡片展示的收藏歌曲数 / 歌单数：本地用户与平台用户各取各的
    const statFav = source === 'local' ? loveCount : platformData.favCount
    const statLists =
      source === 'local'
        ? playlistCount
        : platformData.created.length + platformData.collected.length
    const cardTitle =
      source === 'local' ? t('my_page_user_name') : activeAccount?.profile?.name || '未登录'
    // 大卡片名称下的小标题：平台用户显示 CK 状态，本地显示固定文字（无 CK 概念）
    const cardSubtitle =
      source === 'local' ? LOCAL_SUBTITLE : STATUS_TEXT[accountMap[source].status]
    const platformIcon = MY_PAGE_SOURCES.find((item) => item.id === source)?.icon ?? 'artist'

    /*
    平台切换：下游是**底部弹层**（`OnlineMineScreen.kt:3983-4062`，点卡身弹出、选中即关），
    上游旧实现是「在卡片内部向下展开」。两者不是同一个交互，这里按下游改成覆盖层。
    ⚠️ 头像点击仍然是「该平台的登录方式弹层」，与卡身点击（平台切换）不是一件事，
    两个入口分开是下游的语义（`:2230` 头像 / `:2231` 卡身）。
  */
    const selectSource = (id: MyPageSource) => {
      setPlatformSheetOpen(false)
      setSource(id)
    }

    /* ── 账户卡左右滑动切平台（对齐下游 `MineAccountHeroCard`，`OnlineMineScreen.kt:4453-4513`）──
     *
     * 下游数据：阈值 56dp、最大位移 28dp、位移曲线 `1-exp(-|dx|/28)`（阻尼递增，越滑越沉）、
     * 松手弹簧 dampingRatio 0.78 / stiffness 420、**方向与迷你播放器一致（左滑 = 下一个）**。
     *
     * 两个与下游的已知差别，写在这里免得被当成等价实现：
     * 1. 上游没有 `gesture-handler`（`package.json:82` 只有 reanimated）；
     *    这里用 `PanResponder`（JS 线程判向）+ `Animated.Value`（native driver 做位移）。
     * 2. 下游过阈值时有一次触觉反馈（`:4502-4506`）；上游没有 haptics 依赖，本轮不震动，
     *    只在视觉上回弹 —— 这条记入差异说明，不谎称已复刻。
     *
     * 手势归属规则照抄下游：纵向位移大于横向时**不抢手势**，交给页面滚动（否则列表滑不动）。
     */
    const dragX = useRef(new Animated.Value(0)).current
    const swipeSourceRef = useRef<MyPageSource>(source)
    swipeSourceRef.current = source
    const settleAnimRef = useRef<Animated.CompositeAnimation | null>(null)
    const settleCard = useCallback(() => {
      settleAnimRef.current?.stop()
      /*
      ⚠️ 单位陷阱 —— 这是用户 2026-10-30「我的界面的回弹力度太强，哪有一直弹的」的根因。

      下游是 Compose `spring(dampingRatio = 0.78f, stiffness = 420f)`（`OnlineMineScreen.kt:4466`），
      `dampingRatio` 是**阻尼比**（无量纲，0~1）。RN `Animated.spring` 的 `damping` 是**阻尼系数**，
      临界阻尼系数 = 2·√(k·m) = 2·√420 ≈ 40.99。

      原来直接把 `MINE.accountSwipe.dampingRatio`（0.78）塞进 `damping`，实际阻尼比只有
      0.78 / 40.99 ≈ **0.019**（≈ 无阻尼）⇒ 松手后要来回弹十几下才停。

      换算：damping = 2 · ζ · √(k·m) = 2 × 0.78 × √(420 × 1) ≈ **31.97**，
      阻尼比回到下游的 0.78，过冲 = exp(-ζπ/√(1-ζ²)) ≈ **2%**，即「弹一下就停」。
      值仍全部来自 `sectionMetrics.MINE.accountSwipe`，不新增魔数。
    */
      const dampingRatio = MINE.accountSwipe.dampingRatio
      const stiffness = MINE.accountSwipe.stiffness
      const mass = 1
      const damping = 2 * dampingRatio * Math.sqrt(stiffness * mass)
      const anim = Animated.spring(dragX, {
        toValue: 0,
        damping,
        stiffness,
        mass,
        useNativeDriver: true,
      })
      settleAnimRef.current = anim
      anim.start()
    }, [dragX])
    // 用 ref 转发，避免 PanResponder 只创建一次却闭包在旧 source 上
    const swipeByRef = useRef<(step: 1 | -1) => void>(() => {})
    swipeByRef.current = (step: 1 | -1) => {
      const current = swipeSourceRef.current
      const index = MY_PAGE_SOURCES.findIndex((item) => item.id === current)
      if (index < 0) return
      const next = MY_PAGE_SOURCES[(index + step + MY_PAGE_SOURCES.length) % MY_PAGE_SOURCES.length]
      if (next.id !== current) setSource(next.id)
    }
    // 懒创建：PanResponder.create 不必每帧重建（它内部会建手势状态机）
    const swipeResponderRef = useRef<ReturnType<typeof PanResponder.create> | null>(null)
    if (swipeResponderRef.current == null) {
      swipeResponderRef.current = PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, g) =>
          Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderMove: (_evt, g) => {
          settleAnimRef.current?.stop()
          const travel = MINE.accountSwipe.maxTravel
          const limited = travel * (1 - Math.exp(-Math.abs(g.dx) / travel))
          dragX.setValue((g.dx < 0 ? -1 : 1) * limited)
        },
        onPanResponderRelease: (_evt, g) => {
          const threshold = MINE.accountSwipe.threshold
          if (g.dx <= -threshold) swipeByRef.current(1)
          else if (g.dx >= threshold) swipeByRef.current(-1)
          settleCard()
        },
        onPanResponderTerminate: () => settleCard(),
      })
    }
    const swipeResponder = swipeResponderRef.current

    useEffect(() => {
      let mounted = true
      const refresh = () => {
        void getListMusics(LIST_IDS.LOVE).then((musics) => {
          if (!mounted) return
          // 数据未变不触发任何更新
          const count = musics.length
          if (loveCountCache !== count) {
            loveCountCache = count
            setLoveCount(count)
          }
        })
        void getListMusics(LIST_IDS.DEFAULT).then((musics) => {
          if (!mounted) return
          const count = musics.length
          if (auditionCountCache !== count) {
            auditionCountCache = count
            setAuditionCount(count)
          }
        })
      }
      refresh()
      global.app_event.on('myListMusicUpdate', refresh)
      return () => {
        mounted = false
        global.app_event.off('myListMusicUpdate', refresh)
      }
    }, [])

    // 「我的收藏」卡片：平台用户时展示/打开该平台的「我喜欢/收藏」歌单（本地 = love 列表）
    const favRow = source === 'local' ? null : platformData.favorites
    /*
    收藏歌曲数（下游 OnlineMineScreen.kt:2244-2257）：**优先用在线收藏索引的实时条数**。
    在收藏详情里取消收藏 → store 里集合当场少一条并广播 → 这个数字跟着变，不等接口回包。
    集合为空（未登录 / 尚未拉取 / kw·mg 无此集合）时退回接口给的数量，不显示假 0。
  */
    const likedIdCount = useLikedCount(source === 'local' ? 'wy' : source)
    const favCardSongs =
      source === 'local' ? loveCount : likedIdCount > 0 ? likedIdCount : (favRow?.songCount ?? 0)
    const favCardLists =
      source === 'local'
        ? playlistCount
        : platformData.created.length + platformData.collected.length
    const openFavCard = () => {
      if (source === 'local') onOpenPlaylist(LIST_IDS.LOVE)
      else if (favRow) openOnlinePlaylist(favRow.info)
    }

    // 试听列表卡片入口：直接打开本地试听列表（内置列表，与平台用户无关）
    const openAuditionList = () => {
      onOpenPlaylist(LIST_IDS.DEFAULT)
    }

    /*
    心动模式（**仅网易**，下游入口在「我的收藏」卡左下角红心底，`OnlineMineScreen.kt:4698-4728`）。
    链路不重写：`screens/Home/Views/MyPlaylist/heartbeat.ts:10-38` 已经做完
    「取收藏歌 → 随机种子 → `playmode/intelligence/list` 拉流 → 切 heartbeat 播放模式 → 起播」。
    这里只提供两个它要的入参：`playlistId` = 我喜欢的音乐歌单 id（来自已订阅歌单，和下游
    `OnlineSearchService.kt:965-978` 同口径）、`uid`/`cookie` 取当前登录态。
  */
    const openHeartbeat = useCallback(() => {
      const fav = platformData.favorites
      // 渲染条件已要求 favorites 存在；这里再判一次只为类型收口，不弹新文案
      // （`src/lang/*.json` 属设置域，本域不新增 key）
      if (!fav) return
      void startWyHeartbeat(fav.id, String(wyUid ?? ''), String(wyCookie ?? ''))
    }, [platformData.favorites, wyCookie, wyUid])

    const openPlayStats = () => {
      const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
      if (componentId) navigations.pushPlayStatsScreen(componentId)
    }

    // 平台歌单详情：内联覆盖层（与在线歌单列表同一模式）。⚠️ 不能 push 独立屏：
    // SonglistDetail 的硬件返回处理会无条件调用 onBack（handleBack），
    // pushSonglistDetailScreen 不传 onBack → 按返回键即崩 handleBack is not a function
    const [onlineDetail, setOnlineDetail] = useState<OnlinePlaylistInfo | null>(null)
    // ⚠️ 必须是 `useCallback`：它被 `renderPlaylistRow` 当依赖用。写成普通函数的话，
    // 每次父级渲染都换一次身份 → `renderItem` 身份也变 → FlatList 会把**所有行**重渲染一遍，
    // 页面级虚拟化的收益当场归零（这是最容易写错、又完全看不出来的一处）。
    const openOnlinePlaylist = useCallback((info: OnlinePlaylistInfo) => {
      setOnlineDetail(info)
    }, [])
    const closeOnlineDetail = () => {
      setOnlineDetail(null)
    }

    const openDownloadManager = () => {
      const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
      if (componentId) navigations.pushDownloadManagerScreen(componentId)
    }

    /*
    歌单区（2026-10-30 结构改造，管理员批准）：
    旧实现是「页面 `ScrollView` 里嵌 `PlaylistManage` 的 `FlatList`」= RN 禁止的嵌套 VirtualizedList，
    告警照样报、纵向虚拟化等于零。现在页面本身是 `FlatList`，歌单每一行都是它的 item，
    歌单区的状态/数据由 `usePlaylistManage` 提供（本文件不再渲染第二个纵向滚动容器）。
  */
    const manage = usePlaylistManage({
      source,
      onOpenPlaylist,
      onOpenOnlinePlaylist: openOnlinePlaylist,
    })

    /*
    当前 tab 的行数据：歌单行 / 收藏专辑行 / 收藏歌手行统一成 MineListRow，
    三个 tab 的所有行都由**同一个页面级 FlatList** 承载（收藏专辑/歌手不再是 footer 里的嵌套列表）。
  */
    const { rows: listData, refresh: refreshCurrentTab } = useMineListRows(manage)

    /*
    下拉刷新（下游 `OnlineMineScreen.kt:2033-2048` 的 `PullToRefresh`）。
    ⚠️ 与下游的差别照实写：下游的刷新是一整条链路（校验 Cookie → 重拉资料 → 强制重拉当前 tab），
    上游这边拆在三处 —— 本地两个内置列表的计数在这里、当前 tab 的数据在 `refreshCurrentTab`、
    平台 Cookie 校验在上游乐库/我喜欢的既有链路里。所以这里只做前两件，
    并且**专辑/歌手重拉没有返回 Promise**（@画布 的 hook 只给 `onRefresh` + `loading`），
    刷新指示会比数据回来得早。这条进差异说明，不假装是完整的下游语义。
  */
    const [refreshing, setRefreshing] = useState(false)
    const handleRefresh = useCallback(() => {
      setRefreshing(true)
      const startedAt = Date.now()
      void Promise.all([
        getListMusics(LIST_IDS.LOVE).then((musics) => {
          const count = musics.length
          if (loveCountCache !== count) {
            loveCountCache = count
            setLoveCount(count)
          }
        }),
        getListMusics(LIST_IDS.DEFAULT).then((musics) => {
          const count = musics.length
          if (auditionCountCache !== count) {
            auditionCountCache = count
            setAuditionCount(count)
          }
        }),
      ]).finally(() => {
        // 给指示器一个最短可见时间，避免本地计数瞬间命中缓存时「闪一下就没了」
        const remain = Math.max(0, 600 - (Date.now() - startedAt))
        setTimeout(() => setRefreshing(false), remain)
      })
      refreshCurrentTab()
    }, [refreshCurrentTab])

    const keyExtractor = useCallback((item: MineListRow) => item.key, [])

    const renderPlaylistRow = useCallback<ListRenderItem<MineListRow>>(
      ({ item }) => (
        <MineListRowItem
          row={item}
          onOpenPlaylist={onOpenPlaylist}
          onOpenOnlinePlaylist={manage.onOpenOnlinePlaylist}
          platformTitle={manage.platformTitle}
          onShowMenu={manage.handleShowMenu}
        />
      ),
      [onOpenPlaylist, manage.onOpenOnlinePlaylist, manage.platformTitle, manage.handleShowMenu]
    )

    // footer 只剩「我的列表」菜单/弹层栈（新建/重命名/排序/去重/导入导出/同步/删除），不渲染列表本体
    const listFooter = <PlaylistTools toolsRef={manage.toolsRef} />

    /*
    在线卡片补齐（2026-10-30，用户投诉「在线你少了好多卡片」）。下游清单（`OnlineMineScreen.kt`）：

    | 卡 | 标题键 | 副标题来源 | 平台 |
    |---|---|---|---|
    | 每日推荐 | `mine_daily_recommend`（`:646`） | 「M月d日 更新」（`:2258-2261`，纯日期，不需接口） | 所有在线平台 |
    | 我的收藏 | `mine_my_favorites` | 收藏歌曲数（`:2253-2257`） | 所有在线平台 |
    | 网易云盘 | `mine_cloud_disk`（`:647`） | `mine_cloud_disk_sub`（`:678`） | 仅 WY（`:2320-2329`） |
    | 猜你喜欢 | `mine_guess_you_like`（`:679`） | `mine_guess_you_like_sub`（`:680`） | 仅 TX（`:2330-2340`） |

    排布：在线是横向 `LazyRow`、每张 0.46×父宽（`:2299-2343`）；**酷狗只有两张且不横滑**（`:2279-2295`），
    所以 KG 这里也只出两张、不启用横向滚动。本地仍是「我的收藏 + 试听列表」两张等分（`:2262-2278` 是
    「最近播放 + 我的收藏」，上游没有『最近播放』这个本地计数入口，维持现状并记差异 D10）。

    跳转不新建页面：这三块在上游本来就在平台推荐页里（`nav_my_playlist` / `nav_tx_playlist` /
    `nav_kg_playlist`），用 `jumpIntent` 指定子页、由平台页挂载时消费（`core/jumpIntent.ts:16-21`）。
    与下游「我的页内嵌歌曲列表」不同，这条差异照实记（D9），不假装等价。
  */
    const openOnlineRec = useCallback(
      (kind: 'daily' | 'cloud' | 'guess') => {
        if (!onOpenNav) return
        let navId: string
        let intent: JumpIntent
        if (source === 'wy') {
          intent =
            kind === 'cloud'
              ? { source: 'wy', kind: 'cloud', section: 'cloud' }
              : { source: 'wy', kind: 'dailyRec', section: 'daily' }
          navId = 'nav_my_playlist'
        } else if (source === 'tx') {
          intent = { source: 'tx', kind: 'dailyRec', section: kind === 'guess' ? 'guess' : 'daily' }
          navId = 'nav_tx_playlist'
        } else if (source === 'kg') {
          intent = { source: 'kg', kind: 'dailyRec', section: 'recommend' }
          navId = 'nav_kg_playlist'
        } else return
        setJumpIntent(intent)
        onOpenNav(navId)
      },
      [onOpenNav, source]
    )

    const { width: windowWidth } = useWindowDimensions()
    // 下游 `fillParentMaxWidth(0.46f)`（`:2304/2312/2325/2336`）：卡宽 = 内容宽 × 0.46
    const onlineCardWidth = Math.round(
      (windowWidth - MINE.pagePaddingH * 2) * MINE.quickCard.widthRatio
    )
    const dailySubtitle = t('my_page_card_daily_sub', {
      date: `${new Date().getMonth() + 1}月${new Date().getDate()}日`,
    })

    /*
    一张快捷卡（标题 + 副标题 + 卡底：可选红心底 + 实心圆箭头）。本地两张、在线两到三张共用同一份，
    避免同一张卡在两处各写一遍样式（上一轮「实心圆底只写了一半」就是重复代码堆出来的）。
    `fixedWidth` 给在线横向行用；本地走 `flex: 1` 等分。
  */
    const renderQuickCard = ({
      title,
      subtitle,
      onPress,
      withHeart = false,
      fixedWidth,
    }: {
      title: string
      subtitle: string
      onPress: () => void
      withHeart?: boolean
      fixedWidth?: number
    }) => (
      <TouchableOpacity
        key={title}
        style={[
          fixedWidth == null ? styles.musicCard : styles.musicCardH,
          fixedWidth == null ? null : { width: fixedWidth },
          {
            backgroundColor: theme['c-content-background'],
            borderColor: theme['c-border-background'],
          },
        ]}
        activeOpacity={0.7}
        onPress={onPress}
      >
        <Text size={MINE.quickCard.titleFont} color={theme['c-font']} numberOfLines={1}>
          {title}
        </Text>
        <Text
          size={MINE.quickCard.subFont}
          color={theme['c-font-label']}
          style={styles.cardSub}
          numberOfLines={1}
        >
          {subtitle}
        </Text>
        <View style={styles.cardFooterRow}>
          {withHeart && source === 'wy' && platformData.favorites ? (
            <TouchableOpacity
              style={[styles.heartBtn, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}
              activeOpacity={0.7}
              onPress={openHeartbeat}
              accessibilityRole="button"
              accessibilityLabel={t('play_heartbeat')}
            >
              <Icon name="love-filled" size={MINE.heart.icon} color={MINE.heart.color} />
            </TouchableOpacity>
          ) : null}
          <View style={styles.cardFooterSpacer} />
          <View
            style={[styles.cardFooter, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}
          >
            <Icon name="chevron-right" size={MINE.quickCard.iconInner} color={theme['c-font']} />
          </View>
        </View>
      </TouchableOpacity>
    )

    /*
    底部让位：下游是 `bottomDockSafePadding(4.dp)`（`OnlineMineScreen.kt:2058`）。
    唯一出口在 `dockClearance.ts`（Dock 域定义、其余域消费）。
    ⚠️ 不能塞进 `createStyle`：那里会对 paddingBottom 再走一次 getLayoutScale，值被放大两次。
  */
    const bottomPadding = useBottomPlayerSafePadding()
    /*
    双 Dock 滚动折叠（X3）：状态归 Dock 一侧（`useDockCompact.tsx` 的 Provider 在 `Content.tsx`），
    页面只转发滚动事件。**没有 Provider（push 屏 / 旧布局）时原样返回 `own`，零额外监听**。
    本页只有 1 个纵向滚动面（下面这个页面级 FlatList）→ 只接这一处；
    平台切换弹层里没有列表，横向滚动面也不存在，所以没有“不该接”的面。
  */
    // Dock 折叠已删除（2026-10-30），原先为折叠接的 onScroll 转发一并移除

    return (
      <>
        {/* 状态栏透明化由本页自持：正常布局是 Header 里渲染 StatusBar，「我的」页不套 Header，
          不补的话原生状态栏回到默认黑底（2026-10-03 顶部黑条 bug） */}
        <StatusBar />
        <FlatList
          style={{ ...styles.container, paddingTop: statusBarHeight }}
          data={listData}
          renderItem={renderPlaylistRow}
          keyExtractor={keyExtractor}
          /*
          虚拟化旋钮：歌单行是 64dp 上下（`PlaylistManage` 的 `playlistCard`），一屏可见 6~8 行；
          8/5 是保守档，一次建一屏再多一点，滚动时不会出现空白格。
          `removeClippedSubviews` 不开启 —— 行里有绝对定位的三点菜单按钮，裁剪会把它切掉。
        */
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={theme['c-font']}
              colors={[theme['c-primary']]}
            />
          }
          ListHeaderComponent={
            <>
              {/* 大标题「我的」+ 右侧下载/设置按钮：与搜索/榜单页同一规格（状态栏下 10 起标题），
          三页 Tab 大标题在同一高度（2026-10-03 统一） */}
              <View style={styles.titleRow}>
                {/* 汉堡只在有抽屉的壳里出现（见上方 showDrawerBtn 注释）；
                    负 marginLeft 抵消按钮的 padding，标题视觉位置与原来逐像素一致 */}
                <View style={styles.titleLeft}>
                  <DrawerMenuButton />
                  <Text size={22} color={theme['c-font']} style={styles.pageTitle}>
                    {t('bottom_nav_mine')}
                  </Text>
                </View>
                <View style={styles.topBar}>
                  {/*
            顶栏动作：顺序与显隐由设置「显示与排序」决定（下游 `OnlineMineScreen.kt:1880-1888`
            读的就是同一组键 homeTopBarActionOrder / homeHiddenTopBarActions）。
            上游只有 3 个 id 有真实页面 —— analytics（听歌统计 `navigation.ts:876`）、
            download（下载管理 `:831`）、settings；`random` / `ai` / `source` 上游无实现，
            **直接不渲染、也不占位**，记进差异说明（不许拿相近图标顶上）。
          */}
                  {topBarActions.map((id) => {
                    if (id === 'analytics') {
                      return (
                        <TouchableOpacity
                          key={id}
                          style={styles.gearBtn}
                          activeOpacity={0.7}
                          onPress={openPlayStats}
                          accessibilityRole="button"
                        >
                          <SvgIcon name="analytics-trend" size={22} color={theme['c-font']} />
                        </TouchableOpacity>
                      )
                    }
                    if (id === 'download') {
                      return (
                        <TouchableOpacity
                          key={id}
                          style={styles.gearBtn}
                          activeOpacity={0.7}
                          onPress={openDownloadManager}
                          accessibilityRole="button"
                        >
                          <Icon name="download-2" size={22} color={theme['c-font']} />
                        </TouchableOpacity>
                      )
                    }
                    if (id === 'settings') {
                      return (
                        <TouchableOpacity
                          key={id}
                          style={styles.gearBtn}
                          activeOpacity={0.7}
                          onPress={onOpenSettings}
                          accessibilityRole="button"
                        >
                          <Icon name="setting" size={22} color={theme['c-font']} />
                        </TouchableOpacity>
                      )
                    }
                    // random / ai / source：上游无对应页面，不渲染（差异说明项）
                    return null
                  })}
                </View>
              </View>

              {/* 平台账户卡：卡身点击 = 平台切换弹层（下游 `:2231`）、头像点击 = 该平台登录方式弹层（`:2230`）、
          左右滑动 = 上一个/下一个平台（`:4453-4513`）。三重交互各自独立，不要合并 */}
              <Animated.View
                {...swipeResponder.panHandlers}
                style={[
                  styles.userCard,
                  {
                    backgroundColor: theme['c-content-background'],
                    borderColor: theme['c-border-background'],
                  },
                  { transform: [{ translateX: dragX }] },
                ]}
              >
                <TouchableOpacity
                  style={styles.userCardMain}
                  activeOpacity={0.8}
                  onPress={() => setPlatformSheetOpen(true)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: platformSheetOpen }}
                >
                  {source !== 'local' && activeAccount?.profile?.avatar ? (
                    <Image url={activeAccount.profile.avatar} style={styles.platformAvatar} />
                  ) : (
                    <View
                      style={[
                        styles.avatar,
                        { backgroundColor: theme['c-primary-light-700-alpha-500'] },
                      ]}
                    >
                      <SvgIcon
                        name={source === 'local' ? 'artist' : platformIcon}
                        size={26}
                        color={theme['c-primary-font-active']}
                      />
                    </View>
                  )}
                  <View style={styles.userMeta}>
                    {/* 三行字号对齐下游：名字 18 / CK 状态 13 / 歌单统计 12（`OnlineMineScreen.kt:4556/4565/4572`） */}
                    <Text size={MINE.accountFont.name} color={theme['c-font']} numberOfLines={1}>
                      {cardTitle}
                    </Text>
                    <Text
                      size={MINE.accountFont.status}
                      color={theme['c-font-label']}
                      numberOfLines={1}
                    >
                      {cardSubtitle}
                    </Text>
                    <Text
                      size={MINE.accountFont.stat}
                      color={theme['c-font-label']}
                      numberOfLines={1}
                    >
                      {t('my_page_stat_love', { num: statFav })} /{' '}
                      {t('my_page_stat_playlists', { num: statLists })}
                    </Text>
                  </View>
                </TouchableOpacity>
              </Animated.View>

              <Text
                size={MINE.sectionTitle.font}
                color={theme['c-font-label']}
                style={styles.sectionTitle}
              >
                {t('my_page_section_music')}
              </Text>

              {source === 'local' ? (
                <View style={styles.cardsRow}>
                  {/* 顺序按下游 `OnlineMineScreen.kt:2263-2277` 的 LOCAL 分支：左「试听列表」右「我的收藏」。
              之前是反的（收藏在左），名称本身两边一致 —— 下游 `mine_listen` 的原文就是「试听列表」
              （`res/values/strings.xml:2571`）。 */}
                  {renderQuickCard({
                    title: t('list_name_default'),
                    subtitle: t('my_page_count_songs', { num: auditionCount }),
                    onPress: openAuditionList,
                  })}
                  {renderQuickCard({
                    title: t('list_name_love'),
                    subtitle: `${t('my_page_count_songs', { num: favCardSongs })} · ${t(
                      'my_page_count_lists',
                      {
                        num: favCardLists,
                      }
                    )}`,
                    onPress: openFavCard,
                    withHeart: true,
                  })}
                </View>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  scrollEnabled={source !== 'kg'}
                  contentContainerStyle={styles.cardsRowScroll}
                >
                  {renderQuickCard({
                    title: t('my_page_card_daily'),
                    subtitle: dailySubtitle,
                    onPress: () => openOnlineRec('daily'),
                    fixedWidth: onlineCardWidth,
                  })}
                  {renderQuickCard({
                    title: t('list_name_love'),
                    subtitle: t('my_page_count_songs', { num: favCardSongs }),
                    onPress: openFavCard,
                    withHeart: true,
                    fixedWidth: onlineCardWidth,
                  })}
                  {source === 'wy'
                    ? renderQuickCard({
                        title: t('my_page_card_cloud'),
                        subtitle: t('my_page_card_cloud_sub'),
                        onPress: () => openOnlineRec('cloud'),
                        fixedWidth: onlineCardWidth,
                      })
                    : null}
                  {source === 'tx'
                    ? renderQuickCard({
                        title: t('my_page_card_guess'),
                        subtitle: t('my_page_card_guess_sub'),
                        onPress: () => openOnlineRec('guess'),
                        fixedWidth: onlineCardWidth,
                      })
                    : null}
                </ScrollView>
              )}

              {/* 2026-10-30 19:20：删除「插件管理」区块（音源管理 / 音源测试）。
          下游 `OnlineMineScreen.kt` 的「我的」页整页没有这一块 —— 它只有 账户卡 → 我的音乐双联卡
          → 歌单 tab 胶囊 → 行列表（`:2223-2393` 是完整顺序，中间没有音源入口）。
          两个入口在设置页仍在，且是同一个 Section：`Setting/settings/index.tsx:11`
          （`Section title={t('setting_source_manage')}`）与 `:3` 的 `SourceTest standalone`。
          要恢复只需把本块加回（原样式 `pluginCard`/`pluginRow`/`pluginLabel`/`pluginDivider`
          与 `openPlugin` 一并删了，恢复时按 git diff 取回即可）。 */}

              {/* 歌单 tab 行（自建 N / 收藏 N / 收藏专辑 / 收藏歌手 + 新建按钮）；
          它下面的歌单行由本页 FlatList 的 data 渲染，不再嵌一个列表 */}
              <PlaylistTabs state={manage} />
            </>
          }
          ListFooterComponent={listFooter}
          contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]}
          showsVerticalScrollIndicator={false}
        />
        {/* 平台切换弹层（下游 `OnlineMineScreen.kt:3983-4062`）：点卡身弹出、选中即关、点空白关闭 */}
        <Modal
          transparent
          visible={platformSheetOpen}
          animationType="fade"
          onRequestClose={() => setPlatformSheetOpen(false)}
        >
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setPlatformSheetOpen(false)}
          >
            {/* 面板自身吃掉点击，避免按在面板空白处也把弹层关掉 */}
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => {}}
              style={[styles.sheetPanel, { backgroundColor: theme['c-content-background'] }]}
            >
              <View
                style={[styles.switchDivider, { backgroundColor: theme['c-border-background'] }]}
              />
              {MY_PAGE_SOURCES.map((item) => {
                const selected = item.id === source
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.switchOption}
                    activeOpacity={0.72}
                    onPress={() => selectSource(item.id)}
                  >
                    {/* 固定尺寸图标槽位：各 SvgIcon 实际宽度不一（QQ 自带 1.3 倍、artist 描边留白多），
                    不加槽位会导致每行文字起点参差（图标与名称不对齐的根因） */}
                    <View style={styles.switchOptionIcon}>
                      <SvgIcon
                        name={item.icon}
                        size={18}
                        color={selected ? theme['c-primary'] : theme['c-font-label']}
                      />
                    </View>
                    <View style={styles.switchOptionMeta}>
                      <Text
                        size={14}
                        style={selected ? styles.switchOptionBold : null}
                        color={selected ? theme['c-primary'] : theme['c-font']}
                        numberOfLines={1}
                      >
                        {item.id === 'local' ? t('my_page_user_name') : item.title}
                      </Text>
                    </View>
                  </TouchableOpacity>
                )
              })}
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
        {/* 平台歌单详情覆盖层（对齐 TxPlaylist/PlaylistList 的内联模式） */}
        {onlineDetail && (
          <View style={[StyleSheet.absoluteFill, styles.detailOverlay]}>
            <SonglistDetail
              info={onlineDetail}
              onBack={closeOnlineDetail}
              initialScrollToInfo={null}
            />
          </View>
        )}
      </>
    )
  }
)

const styles = createStyle({
  container: {
    flex: 1,
    // 下游 LazyColumn contentPadding start/end 12（`OnlineMineScreen.kt:2055-2056`）
    paddingHorizontal: MINE.pagePaddingH,
  },
  content: {
    // paddingBottom 由 useBottomDockSafePadding(MINE.bottomClearanceExtra) 在渲染时给（唯一出口）
  },
  // 标题行：大标题 + 右侧按钮组（与搜索/榜单页同一垂直定位：状态栏下 10）
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  // 左侧「汉堡 + 标题」：汉堡是 `DrawerMenuButton`（v3 有抽屉时才画），
  // 不进 topBar 那套由设置驱动的图标组
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  // 下游小顶栏标题字重 Medium（`components/WalnutTopAppBar.kt:256` FontWeight.Medium），
  // 字号沿用三页统一的 22（= Miuix title3），只改字重
  pageTitle: {
    fontWeight: '500',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  // padding 7 → 按钮总高 36，与榜单刷新按钮/搜索识曲按钮同高（标题行行高三页一致）
  gearBtn: {
    padding: 7,
  },
  detailOverlay: {
    zIndex: 10,
    elevation: 10,
  },
  userCard: {
    marginTop: 6,
    // 下游账户卡内距 h16·v14、圆角 16（`OnlineMineScreen.kt:4520-4525`）
    paddingHorizontal: MINE.accountCard.paddingH,
    paddingVertical: MINE.accountCard.paddingV,
    borderRadius: MINE.accountCard.radius,
    borderWidth: 1,
  },
  // 卡片主行（头像 + 名称/数量），点击触发展开
  // 平台切换弹层（底部面板）：遮罩 + 面板
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  sheetPanel: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 28,
  },
  userCardMain: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  // 展开区：卡片内顶部分隔线 + 平台选项行
  switchDivider: {
    height: 1,
    marginTop: 12,
    marginBottom: 4,
  },
  switchOption: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
  },
  switchOptionIcon: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchOptionMeta: {
    flex: 1,
    minWidth: 0,
    marginLeft: 12,
  },
  switchOptionBold: {
    fontWeight: '600',
  },
  avatar: {
    width: MINE.accountCard.avatar,
    height: MINE.accountCard.avatar,
    borderRadius: MINE.accountCard.avatar / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 平台用户头像（有 avatar 时直接铺图，与 avatar 同尺寸）
  platformAvatar: {
    width: MINE.accountCard.avatar,
    height: MINE.accountCard.avatar,
    borderRadius: MINE.accountCard.avatar / 2,
  },
  userMeta: {
    // 下游头像右间距 12（OnlineMineScreen.kt:4549）
    marginLeft: MINE.accountCard.avatarGap,
    gap: 4,
  },
  sectionTitle: {
    // 下游区块上下各留 8dp 空（Spacer(8)，OnlineMineScreen.kt:2238/2346/2395）
    marginTop: MINE.blockGap,
    marginBottom: MINE.blockGap,
    // 另加内距 h4·v2（下游 `:4585-4591` 的 `padding(horizontal = 4.dp, vertical = 2.dp)`）
    paddingHorizontal: MINE.sectionTitle.paddingH,
    paddingVertical: MINE.sectionTitle.paddingV,
  },
  cardsRow: {
    flexDirection: 'row',
    // 下游两张快捷卡同行间距 8dp（OnlineMineScreen.kt:2282）
    gap: MINE.blockGap,
  },
  musicCard: {
    flex: 1,
    padding: MINE.quickCard.padding,
    borderRadius: MINE.quickCard.radius,
    minHeight: 100,
    borderWidth: 1,
  },
  // 在线横向行的卡：与 `musicCard` 同规格但不吃 flex，宽度由调用点按 0.46×内容宽给
  musicCardH: {
    padding: MINE.quickCard.padding,
    borderRadius: MINE.quickCard.radius,
    minHeight: 100,
    borderWidth: 1,
  },
  // 在线横向行容器：卡间距 8（下游 `Arrangement.spacedBy(8.dp)`，`OnlineMineScreen.kt:2299`）
  cardsRowScroll: {
    flexDirection: 'row',
    gap: MINE.blockGap,
    paddingRight: MINE.blockGap,
  },
  cardSub: {
    marginTop: 6,
  },
  cardFooter: {
    marginTop: 'auto',
    // 下游是**实心圆底**（`walnutOverlayCardColor()`）而不是描边圆，内图标 16（`:4746-4757`）
    width: MINE.quickCard.iconBtn,
    height: MINE.quickCard.iconBtn,
    borderRadius: MINE.quickCard.iconBtn / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 卡底一行：左心动底 + 右箭头（下游同一 Row 内两端对齐，`OnlineMineScreen.kt:4723-4760`）
  cardFooterRow: {
    marginTop: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardFooterSpacer: {
    flex: 1,
  },
  // 心动模式红心底：26dp 圆底（`:4731-4735`）
  heartBtn: {
    width: MINE.heart.btn,
    height: MINE.heart.btn,
    borderRadius: MINE.heart.btn / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
