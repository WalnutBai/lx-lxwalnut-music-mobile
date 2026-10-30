/**
 * 样式四专属首页（2026-10-30 重写：1:1 同步下游 Compose 首页）
 *
 * 下游真源（只读）：
 *  - 页面骨架  `ui/home/DashboardHomeScreen.kt:44-219`（顶栏 + 平台状态 + 12dp 水平缩进 + HomeFeedContent）
 *  - 分区与交互 `ui/home/HomeFeedContent.kt:96-888`（平台胶囊 / 展示图 / 第一排大卡 / 推荐歌单 /
 *              推荐榜单 / 新歌速递 / 主页推荐 / 新专辑 / 歌曲推荐 / 热门歌手 / MV 精选 / 骨架 / 下拉刷新）
 *  - 数据与快照 `data/online/HomeFeedService.kt`（分区取数、30min+跨天过期、快照固化）
 *
 * 共享件（管理员 2026-10-30 通则，本文件全部走它们，不许自己再手搓）：
 *  - `components/section/HorizontalRow`  ← 下游 `LazyRow` 的唯一等价物（带 getItemLayout）
 *  - `components/section/SectionHeader`  ← 下游分区标题 + 「更多 ›」
 *  - `theme/sectionMetrics`              ← dp 常量唯一来源（本文件不得写字面量尺寸）
 *
 * 与旧版的差异（旧版是「日推 hero + 竖排日推歌单 + 三条占位假卡 + 平台歌单」，下游没有这些区）：
 *  ① 删掉「占位歌单一/二/三」假卡（是造数据，不是设计）
 *  ② 整页 `ScrollView + map` → `FlatList` 纵向虚拟化；9 处横滑行全部 `HorizontalRow`
 *  ③ 新增：平台胶囊（长按 = 刷新该平台）、第一排大卡、推荐榜单、骨架框架、下拉刷新、快照固化
 *  ④ 平台从 3 家扩到 5 家（企鹅/网易/酷狗/酷我/咪咕），与下游 `HomeFeedContent.kt:88-94` 一致
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  TouchableOpacity,
  View,
  type ListRenderItem,
} from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import AppLogo from '@/components/common/AppLogo'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useHomeTopBarActions, useSetting, type HomeTopBarActionId } from '@/store/setting/hook'
import StatusBar from '@/components/common/StatusBar'
import HorizontalRow from '@/components/section/HorizontalRow'
import SectionHeader from '@/components/section/SectionHeader'
import DrawerMenuButton from './DrawerMenuButton'
import { CARD, FONT, PAGE, RADIUS, WALLPAPER } from '@/theme/sectionMetrics'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { getListDetail } from '@/core/leaderboard'
import { setTempList, setActiveList } from '@/core/list'
import { clearPlayedList } from '@/core/player/playedList'
import { playList } from '@/core/player/player'
import { LIST_IDS } from '@/config/constant'
import { toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import type { ListInfoItem } from '@/store/songlist/state'
import SonglistDetail from '@/screens/SonglistDetail'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import {
  BOARD_ROW_LIMIT,
  RICH_SOURCES,
  cachedFeed,
  currentLoginMark,
  emptyFeed,
  fetchFeed,
  hasContent,
  invalidate,
  isLoaded,
  loadForFirstFrame,
  loadedMarkOf,
  saveFeed,
  visibleFeedSources,
  type AlbumCard,
  type ArtistCard,
  type BoardCard,
  type FeatureCard,
  type FeedSource,
  type HomeFeedSnapshot,
  type MvCard,
  type OnlineSong,
} from './homeFeed'

const DAILY_TEMP_LIST_ID = 'home_daily_recommend'

/**
 * 「首页展示图片」的 URI 键。下游是 `KEY_HOME_FEATURE_WALLPAPER_URI`（`SettingsManager.kt:2841`），
 * 上游 **@设置 还没落这个键**（队长 2026-10-30：等界面结构定下来再加，别先加死键）。
 *
 * 因此这里**只读不写**：缺键 → `''` → 整块不渲染，不可能出现空图框。
 * 键名一旦由 @设置 定稿，**只改这一行常量**，渲染路径不用动。
 */
const HOME_WALLPAPER_SETTING_KEY = 'home.featureWallpaperUri'

/** 像素化后的卡片尺寸：dp 只从 sectionMetrics 来，换算只在这里做一次 */
const PX = {
  square: scaleSizeW(CARD.square),
  songSmall: scaleSizeW(CARD.songSmall),
  songFeature: scaleSizeW(CARD.songFeature),
  rowTallW: scaleSizeW(CARD.rowTall.width),
  rowTallH: scaleSizeH(CARD.rowTall.height),
  rowWideW: scaleSizeW(CARD.rowWide.width),
  rowWideH: scaleSizeH(CARD.rowWide.height),
  mvW: scaleSizeW(CARD.mv),
  mvH: scaleSizeH((CARD.mv * 9) / 16),
  artistUnit: scaleSizeW(CARD.artistUnit),
  artistAvatar: scaleSizeW(CARD.artistAvatar),
}

const S = StyleSheet.create({
  container: { flex: 1 },
  /** 顶栏：下游小号 TopAppBar（`DashboardHomeScreen.kt:88-93`，title 取 tab_home、titleStartPadding 20dp） */
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    paddingLeft: scaleSizeW(20),
    paddingRight: scaleSizeW(PAGE.paddingH),
  },
  topBarTitle: { flex: 1 },
  topBarBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  /** 顶部内边距走 sectionMetrics；**底部让位不写在这里**（Dock 的 hook 返回值要 inline 传，放进 createStyle 会被二次缩放） */
  listContent: { paddingTop: scaleSizeH(PAGE.scrollPaddingTop) },
  // 卡内页（第一排卡 / 榜单卡在本页铺开，下游是压栈详情）
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(PAGE.paddingH),
    paddingBottom: 6,
  },
  detailBack: { paddingRight: scaleSizeW(10), paddingVertical: 6 },
  detailTitles: { flex: 1 },
  /** 卡内页头图区：封面 + 标题 + N 首 + 播放全部（此前只有一行标题，被用户判为「做一半」） */
  detailHead: {
    flexDirection: 'row',
    paddingHorizontal: scaleSizeW(PAGE.paddingH),
    paddingBottom: scaleSizeH(10),
  },
  detailCoverWrap: { marginRight: scaleSizeW(12) },
  detailHeadInfo: { flex: 1, justifyContent: 'space-between', paddingVertical: 2 },
  detailSongRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(PAGE.paddingH),
    paddingVertical: 8,
  },
  detailSongCover: { marginRight: scaleSizeW(10) },
  playAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 32,
    borderRadius: 16,
    paddingHorizontal: scaleSizeW(14),
  },
  songIndex: { width: scaleSizeW(28) },
  songInfo: { flex: 1 },
  chipsWrap: { paddingTop: 6, paddingBottom: 4, alignItems: 'center' },
  /** 大胶囊外壳：下游是 `PlayerStylePillBar`（小胶囊套在大胶囊里，不是一排独立按钮） */
  chipsPill: { flexDirection: 'row', alignItems: 'center', borderRadius: 20, padding: 3 },
  chip: {
    height: 32,
    borderRadius: 16,
    paddingHorizontal: scaleSizeW(11),
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemColumn: { justifyContent: 'flex-start' },
  skeletonRow: { flexDirection: 'row', paddingHorizontal: scaleSizeW(PAGE.paddingH) },
  nameText: { marginTop: 6 },
  // 第一排竖卡（下游 HomeFeedContent.kt:1325-1407）
  featureCard: { overflow: 'hidden', justifyContent: 'space-between' },
  featureCover: { ...StyleSheet.absoluteFillObject },
  featureLabelBg: {
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.35)',
    paddingHorizontal: scaleSizeW(9),
    paddingVertical: 3,
    margin: scaleSizeW(10),
    alignSelf: 'flex-start',
  },
  featureBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.32)',
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: 8,
  },
  featureBottomText: { flex: 1 },
  featurePlayBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  // 企鹅宽卡（下游 :1414-1495）：**右上角 88×88 封面贴片**（`:1436` `.size(88.dp)`，距顶 12 / 距右 14，r10）
  wideCover: {
    position: 'absolute',
    top: scaleSizeH(12),
    right: scaleSizeW(14),
    width: scaleSizeW(88),
    height: scaleSizeW(88),
  },
  wideLabel: {
    position: 'absolute',
    top: scaleSizeH(12),
    left: scaleSizeW(16),
    width: scaleSizeW(112),
  },
  wideBottom: {
    position: 'absolute',
    left: scaleSizeW(16),
    right: scaleSizeW(70),
    bottom: scaleSizeH(12),
  },
  widePlayBtn: {
    position: 'absolute',
    right: scaleSizeW(14),
    bottom: scaleSizeH(12),
    width: scaleSizeW(44),
    height: scaleSizeW(44),
    borderRadius: scaleSizeW(22),
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 播放量角标（下游 :1238-1252）
  countBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.42)',
    paddingHorizontal: scaleSizeW(7),
    paddingVertical: 2,
  },
  // 骨架（下游 :894-918）
  skeletonBar: { height: 10, borderRadius: 5, marginTop: 6 },
  artistAvatar: { borderRadius: PX.artistAvatar / 2 },
  artistName: { marginTop: 5 },
})

/** 两列一组（下游 `HomeFeedContent.kt:811` 的 `chunked(2)`） */
const chunk2 = <T,>(arr: T[]): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += 2) out.push(arr.slice(i, i + 2))
  return out
}

type Props = {
  /** 「更多榜单 / 更多歌单」入口：下游切到榜单页对应 Tab（`HomeFeedContent.kt:675/698`）。由宿主注入。 */
  onOpenBoards?: (tab: 'boards' | 'playlists') => void
  /**
   * 顶栏动作（下游 `DashboardHomeScreen.kt:88-179` 六个可排序可隐藏的 id：
   * `random / analytics / ai / download / settings / source`）。
   * **上游只有三个真有页面/能力**（@设置 2026-10-30 实测）：
   *   `download` → `navigation.ts:831 pushDownloadManagerScreen`（图标 `download-2` 存在）
   *   `settings` → 我的页已在用（图标 `setting` 存在）
   *   `analytics` → `navigation.ts:876 pushPlayStatsScreen`，**但 `selection.json` 53 个图标里没有统计类**，
   *                 不是缺回调而是缺图标资源，见 D-3②
   * `random` / `ai` / `source` 上游**无任何实现**（全 `src/` 搜 `AiChat` / `SourceSwitch` 为空），
   * 所以本页不渲染它们，也不拿别的图标顶上。
   */
  onOpenDownloads?: () => void
  onOpenSettings?: () => void
  onOpenAnalytics?: () => void
  /** 下钻入口三件：下游分别进专辑/歌手详情、播 MV（`HomeFeedContent.kt:432-486`）。宿主未接线时不响应。 */
  onOpenAlbum?: (album: AlbumCard) => void
  onOpenArtist?: (artist: ArtistCard) => void
  onOpenMv?: (mv: MvCard) => void
}

type Section =
  | { key: 'wallpaper'; uri: string }
  | { key: 'feature'; cards: FeatureCard[] }
  | { key: 'playlists'; items: ListInfoItem[] }
  | { key: 'boards'; items: BoardCard[] }
  | { key: 'newSongs'; songs: OnlineSong[]; skeleton: boolean }
  | { key: 'homeRecommend'; songs: OnlineSong[]; skeleton: boolean }
  | { key: 'newAlbums'; items: AlbumCard[]; skeleton: boolean }
  | { key: 'kugouRecommend'; songs: OnlineSong[]; skeleton: boolean }
  | { key: 'artists'; items: ArtistCard[] }
  | { key: 'mvs'; items: MvCard[]; skeleton: boolean }
  | { key: 'skeleton'; kind: 'feature' | 'song' | 'square' }

const HomePage = ({
  onOpenBoards,
  onOpenAlbum,
  onOpenArtist,
  onOpenMv,
  onOpenDownloads,
  onOpenSettings,
  onOpenAnalytics,
}: Props) => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()

  const [source, setSource] = useState<FeedSource>('wy')
  const [feed, setFeed] = useState<HomeFeedSnapshot>(() => emptyFeed('wy'))
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const handledTickRef = useRef(0)
  const hydratedRef = useRef(false)
  const [openPlaylist, setOpenPlaylist] = useState<ListInfoItem | null>(null)
  /** 卡内页：第一排单曲卡 / 榜单卡在本页铺开（下游是原地压栈开详情，`HomeFeedContent.kt:357-429`） */
  const [detail, setDetail] = useState<{
    title: string
    subtitle: string
    songs: OnlineSong[]
    /** 头图：卡片封面带过来，没有则色块兜底（`Cover` 的既有行为） */
    cover?: string
  } | null>(null)
  const safeBottom = useBottomPlayerSafePadding()
  // Dock 折叠：状态由 DockHost 侧持有，这里只转发（useDockCompact 的可组合回调）。
  // 只接页面级 FlatList；卡内页（detail.songs）那个次生列表不接，否则展开卡内页时会被折叠影响。
  // Dock 折叠已删除（2026-10-30），原先为折叠接的 onScroll 转发一并移除
  /**
   * 顶栏动作：顺序与显隐**完全由设置驱动**（`home.topBarActionOrder` / `home.hiddenTopBarActions`，
   * 归一化语义见 `store/setting/hook.ts:65`），本页不自己写死顺序。
   * 6 个 id 里只渲染上游真有三个，其余三个在上游没有任何实现（见 D-3），**不拿别的图标顶替**。
   */
  const topBarActions = useHomeTopBarActions()
  /**
   * 「首页展示图片」（下游 `HomeFeedContent.kt:616-625`）：读设置里的 URI，**空则不渲染**。
   * `useSetting()` 订阅 `configUpdated`，所以设置里改了图会立即反映，不需要重启。
   * 键未落定前恒为 `''`（见 `HOME_WALLPAPER_SETTING_KEY` 的注释）。
   */
  const setting = useSetting()
  const wallpaperUri = String((setting as any)?.[HOME_WALLPAPER_SETTING_KEY] ?? '')
  /**
   * 可见平台：按设置 `home.hiddenOnlinePlatforms` 过滤（下游 `HomeFeedContent.kt:144-149`）。
   * `setting` 变一次就重算，所以设置里勾掉一个平台，胶囊立刻少一个、不用重启。
   */
  const sources = useMemo(() => visibleFeedSources(), [setting])
  /**
   * 过滤后「当前平台不可见」必须自动切到第一个可见平台。
   * 不做这一步的症状是：用户隐藏了正在看的平台，页面还停在它上面，而胶囊里已经没有它了
   * —— 看着像卡死，其实只是没有入口能切回来。
   */
  useEffect(() => {
    if (!sources.length) return
    if (!sources.some((s) => s.id === source)) setSource(sources[0].id)
  }, [sources, source])
  const playingRef = useRef(false)
  const showSkeleton = !hasContent(feed)

  // ── 首帧 + 固化守卫 + 拉取（顺序不能反，下游 HomeFeedContent.kt:196-256）──
  useEffect(() => {
    let mounted = true
    void (async () => {
      // ① 首帧：进程内存 → 磁盘快照（不看新鲜度，先出内容、不闪空白）
      if (!hydratedRef.current) {
        const first = cachedFeed(source) ?? (await loadForFirstFrame(source))
        if (mounted && first && first.source === source) setFeed(first)
        hydratedRef.current = true
      }
      if (!mounted) return
      // ② 固化守卫：已固化 + 登录态没变 + 非手动刷新 + 有内容 → 一次接口都不打
      if (
        refreshTick === handledTickRef.current &&
        isLoaded(source) &&
        loadedMarkOf(source) === currentLoginMark(source) &&
        hasContent(cachedFeed(source) ?? emptyFeed(source))
      )
        return
      // ③ 拉取：空结果绝不覆盖界面、绝不写固化层
      setBusy(true)
      try {
        const data = await fetchFeed(source)
        if (!mounted) return
        if (!hasContent(data)) return // 下游 :240 —— 全平台失败时 feed() 会「成功返回空数据」
        setFeed(data)
        saveFeed(data)
      } catch (e: any) {
        if (!mounted) return
        if (!hasContent(cachedFeed(source) ?? emptyFeed(source)))
          toast(e?.message ?? '首页加载失败')
      } finally {
        if (mounted) {
          setBusy(false)
          handledTickRef.current = refreshTick
        }
      }
    })()
    return () => {
      mounted = false
    }
  }, [source, refreshTick])

  useEffect(() => {
    hydratedRef.current = false
    handledTickRef.current = 0
    setFeed(cachedFeed(source) ?? emptyFeed(source))
  }, [source])

  // 刷新动画收起：400ms 起步 + 8s 硬超时（下游 HomeFeedContent.kt:552-559）
  useEffect(() => {
    if (!refreshing) return
    let cancelled = false
    const started = Date.now()
    const timer = setInterval(() => {
      if (cancelled) return
      if (!busy || Date.now() - started > 8000) {
        clearInterval(timer)
        setRefreshing(false)
      }
    }, 400)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [refreshing, busy])

  const handleRefresh = useCallback(() => {
    setRefreshing(true)
    setRefreshTick((v) => v + 1)
  }, [])

  /** 长按平台胶囊 = 手动刷新该平台（任意平台都能按，下游 2026-10 修过的坑） */
  const handleLongPressChip = useCallback(
    (id: FeedSource, label: string) => {
      invalidate(id)
      if (id === source) setRefreshTick((v) => v + 1)
      toast(`正在刷新${label}推荐`)
    },
    [source]
  )

  const playSongs = useCallback(async (songs: OnlineSong[], startIndex = 0) => {
    if (playingRef.current || !songs.length) return
    playingRef.current = true
    try {
      await setTempList(DAILY_TEMP_LIST_ID, songs)
      clearPlayedList()
      setActiveList(LIST_IDS.TEMP)
      void playList(LIST_IDS.TEMP, startIndex)
    } catch (e: any) {
      toast(`播放失败: ${e?.message ?? e}`)
    } finally {
      playingRef.current = false
    }
  }, [])

  /** 榜单卡点击 → 取该榜歌曲后**在本页铺开详情**（下游 `HomeFeedContent.kt:393-429` 原地压栈，语义等价） */
  const openBoard = useCallback(
    async (b: BoardCard) => {
      try {
        const res = await getListDetail(`${feed.source}__${b.bangid}`, 1)
        const songs = (res.list ?? []) as OnlineSong[]
        if (!songs.length) {
          toast('榜单加载失败')
          return
        }
        setDetail({ title: b.name, subtitle: `榜单 · ${songs.length} 首`, songs, cover: b.cover })
      } catch (e: any) {
        toast(e?.message ?? '榜单加载失败')
      }
    },
    [feed.source]
  )

  // ── 区块表：顺序即下游顺序，缺数据的区自己消失 ──
  const sections = useMemo<Section[]>(() => {
    const list: Section[] = []
    // 首页展示图片：紧跟平台胶囊之后、随内容滚走（下游 `HomeFeedContent.kt:616-625` 是列表里的一项）
    if (wallpaperUri) list.push({ key: 'wallpaper', uri: wallpaperUri })
    if (RICH_SOURCES.includes(feed.source)) {
      if (feed.featureCards.length) list.push({ key: 'feature', cards: feed.featureCards })
      else if (showSkeleton) list.push({ key: 'skeleton', kind: 'feature' })
    }
    if (feed.playlists.length) list.push({ key: 'playlists', items: feed.playlists })
    else if (showSkeleton) list.push({ key: 'skeleton', kind: 'square' })
    if (feed.boards.length) list.push({ key: 'boards', items: feed.boards })
    if (feed.source !== 'tx') {
      // 新歌速递：企鹅不出现（下游 :717-718，其推荐新歌已并入第一排）
      if (feed.newSongs.length)
        list.push({ key: 'newSongs', songs: feed.newSongs, skeleton: false })
      else if (showSkeleton) list.push({ key: 'newSongs', songs: [], skeleton: true })
    }
    if (feed.homeRecommendSongs.length)
      list.push({ key: 'homeRecommend', songs: feed.homeRecommendSongs, skeleton: false })
    else if (showSkeleton && feed.source === 'tx')
      list.push({ key: 'homeRecommend', songs: [], skeleton: true })
    if (feed.newAlbums.length)
      list.push({ key: 'newAlbums', items: feed.newAlbums, skeleton: false })
    else if (showSkeleton && feed.source === 'wy')
      list.push({ key: 'newAlbums', items: [], skeleton: true })
    if (feed.kugouRecommendSongs.length)
      list.push({ key: 'kugouRecommend', songs: feed.kugouRecommendSongs, skeleton: false })
    else if (showSkeleton && feed.source === 'kg')
      list.push({ key: 'kugouRecommend', songs: [], skeleton: true })
    if (feed.artists.length) list.push({ key: 'artists', items: feed.artists })
    if (feed.mvs.length) list.push({ key: 'mvs', items: feed.mvs, skeleton: false })
    else if (showSkeleton && feed.source === 'wy')
      list.push({ key: 'mvs', items: [], skeleton: true })
    return list
  }, [feed, showSkeleton, wallpaperUri])

  // ── renderItem 一律 useCallback 稳定引用（HorizontalRow 的虚拟化前提之一）──
  const renderSongSmall = useCallback(
    (songs: OnlineSong[]) =>
      ({ item, index }: { item: OnlineSong; index: number }) => (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => void playSongs(songs, index)}
          style={[S.itemColumn, { width: PX.songSmall }]}
        >
          <Cover
            url={item.meta?.picUrl ?? undefined}
            w={PX.songSmall}
            h={PX.songSmall}
            radius={RADIUS.playlistCard}
          />
          <Text
            style={S.nameText}
            size={FONT.cardTitle}
            color={theme['c-primary-font']}
            numberOfLines={1}
          >
            {item.name}
          </Text>
          <Text size={FONT.cardSubtitle} color={theme['c-primary-font']} numberOfLines={1}>
            {item.singer}
          </Text>
        </TouchableOpacity>
      ),
    [playSongs, theme]
  )

  const renderSongFeature = useCallback(
    (songs: OnlineSong[]) =>
      ({ item, index }: { item: OnlineSong; index: number }) => (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => void playSongs(songs, index)}
          style={[S.itemColumn, { width: PX.songFeature }]}
        >
          <Cover
            url={item.meta?.picUrl ?? undefined}
            w={PX.songFeature}
            h={PX.songFeature}
            radius={RADIUS.playlistCard}
          />
          <Text
            style={S.nameText}
            size={FONT.cardTitle}
            color={theme['c-primary-font']}
            numberOfLines={1}
          >
            {item.name}
          </Text>
          <Text size={FONT.cardSubtitle} color={theme['c-primary-font']} numberOfLines={1}>
            {item.singer}
          </Text>
        </TouchableOpacity>
      ),
    [playSongs, theme]
  )

  const renderFeatureCard = useCallback(
    ({ item: card }: { item: FeatureCard }) => {
      const wide = feed.source === 'tx'
      const first = card.songs[0]
      const onPress = () => {
        if (card.playlist) setOpenPlaylist(card.playlist)
        // 单曲队列卡 → 进**本卡自己的歌单页**（下游 `:357-376`，不再一点就替换播放队列）
        else
          setDetail({
            title: card.label,
            subtitle: `首页推荐 · ${card.songs.length} 首`,
            songs: card.songs,
            // 卡内页头图（2026-10-30 保留项：只补详情页，不改首页卡片外观）
            cover: card.cover,
          })
      }
      const iconName = card.playlist ? 'chevron-right' : 'play'
      if (wide) {
        return (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onPress}
            style={[
              S.featureCard,
              { width: PX.rowWideW, height: PX.rowWideH, borderRadius: RADIUS.rowWideCard },
            ]}
          >
            {/*
              企鹅宽卡 = **纯色大卡 + 右上角 88×88 封面贴片**，这是下游 `HomeFeedWideFeatureCard`
              （`HomeFeedContent.kt:1415-1494`）的形态，不是「封面铺满」。
              2026-10-30 我曾按用户「不支持显示背景」的字面把它改成满卡铺满 + 28% 黑纱，
              经 @画布 调研（`:1429-1438` 的 88dp 贴片、`:1426` 每卡定色）确认方向相反，已回退。
              卡片底色用 `card.background`（每卡定色，下游 `:508/:516/:525/:528/:531`），不是主题色。
            */}
            <View style={[StyleSheet.absoluteFill, { backgroundColor: card.background }]} />
            <View style={S.wideCover}>
              <Cover
                url={card.cover}
                w={scaleSizeW(88)}
                h={scaleSizeW(88)}
                radius={scaleSizeW(10)}
              />
            </View>
            <Text style={S.wideLabel} size={20} color="#fff" numberOfLines={2}>
              {card.label}
            </Text>
            <View style={S.wideBottom}>
              <Text size={13} color="#fff" numberOfLines={1}>
                {first?.name ?? ''}
              </Text>
              <Text size={12} color="rgba(255,255,255,0.8)" numberOfLines={1}>
                {first?.singer ?? ''}
              </Text>
            </View>
            <View style={[S.widePlayBtn, { backgroundColor: '#fff' }]}>
              {/* tint 用卡底色（下游 `:1490`），不是主题色 */}
              <Icon name={iconName} size={24} color={card.background} />
            </View>
          </TouchableOpacity>
        )
      }
      return (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onPress}
          style={[
            S.featureCard,
            { width: PX.rowTallW, height: PX.rowTallH, borderRadius: RADIUS.playlistCard },
          ]}
        >
          <View style={[StyleSheet.absoluteFill, { backgroundColor: card.background }]} />
          {/* 竖卡封面铺满 Crop（下游 `:1344`）；空/失败时 `Cover` 内退成应用图标 */}
          <View style={S.featureCover}>
            <Cover url={card.cover} w={PX.rowTallW} h={PX.rowTallH} radius={RADIUS.playlistCard} />
          </View>
          <View style={S.featureLabelBg}>
            <Text size={13} color="#fff" numberOfLines={1}>
              {card.label}
            </Text>
          </View>
          <View style={S.featureBottom}>
            <View style={S.featureBottomText}>
              <Text size={13} color="#fff" numberOfLines={1}>
                {first?.name ?? ''}
              </Text>
              <Text size={11} color="rgba(255,255,255,0.8)" numberOfLines={1}>
                {first?.singer ?? ''}
              </Text>
            </View>
            <View style={[S.featurePlayBtn, { backgroundColor: '#fff' }]}>
              {/* tint 用卡底色（下游 `:1401`） */}
              <Icon name={iconName} size={18} color={card.background} />
            </View>
          </View>
        </TouchableOpacity>
      )
    },
    [feed.source, playSongs]
  )

  const renderPlaylist = useCallback(
    ({ item: p }: { item: ListInfoItem }) => (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => setOpenPlaylist(p)}
        style={[S.itemColumn, { width: PX.square }]}
      >
        <View>
          <Cover url={p.img} w={PX.square} h={PX.square} radius={RADIUS.playlistCard} />
          {p.total ? (
            <View style={S.countBadge}>
              <Text size={10} color="#fff">
                {p.total} 首
              </Text>
            </View>
          ) : null}
        </View>
        {/* 歌单名两行（下游 HomeFeedContent.kt:1255-1263） */}
        <Text
          style={S.nameText}
          size={FONT.cardTitle}
          color={theme['c-primary-font']}
          numberOfLines={2}
        >
          {p.name}
        </Text>
      </TouchableOpacity>
    ),
    [theme]
  )

  const renderBoard = useCallback(
    ({ item: b }: { item: BoardCard }) => (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => void openBoard(b)}
        style={[S.itemColumn, { width: PX.square }]}
      >
        <Cover url={b.cover} w={PX.square} h={PX.square} radius={RADIUS.boardCard} />
        <Text
          style={S.nameText}
          size={FONT.cardTitle}
          color={theme['c-primary-font']}
          numberOfLines={1}
        >
          {b.name}
        </Text>
      </TouchableOpacity>
    ),
    [openBoard, theme]
  )

  const renderAlbum = useCallback(
    ({ item: a }: { item: AlbumCard }) => (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => onOpenAlbum?.(a)}
        style={[S.itemColumn, { width: PX.songFeature }]}
      >
        <Cover url={a.cover} w={PX.songFeature} h={PX.songFeature} radius={RADIUS.playlistCard} />
        <Text
          style={S.nameText}
          size={FONT.cardTitle}
          color={theme['c-primary-font']}
          numberOfLines={1}
        >
          {a.name}
        </Text>
        <Text size={FONT.cardSubtitle} color={theme['c-primary-font']} numberOfLines={1}>
          {a.artist}
        </Text>
      </TouchableOpacity>
    ),
    [onOpenAlbum, theme]
  )

  const renderArtistColumn = useCallback(
    ({ item: col }: { item: ArtistCard[] }) => (
      <View>
        {col.map((artist) => (
          <TouchableOpacity
            key={artist.id}
            activeOpacity={0.8}
            onPress={() => onOpenArtist?.(artist)}
            style={{ width: PX.artistUnit, alignItems: 'center', marginBottom: 8 }}
          >
            <Cover
              url={artist.cover}
              w={PX.artistAvatar}
              h={PX.artistAvatar}
              radius={PX.artistAvatar / 2}
            />
            <Text
              style={S.artistName}
              size={FONT.artistName}
              color={theme['c-primary-font']}
              numberOfLines={1}
            >
              {artist.name}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    ),
    [onOpenArtist, theme]
  )

  const renderMv = useCallback(
    ({ item: m }: { item: MvCard }) => (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => onOpenMv?.(m)}
        style={[S.itemColumn, { width: PX.mvW }]}
      >
        <Cover url={m.cover} w={PX.mvW} h={PX.mvH} radius={RADIUS.playlistCard} />
        <Text
          style={S.nameText}
          size={FONT.cardTitle}
          color={theme['c-primary-font']}
          numberOfLines={1}
        >
          {m.name}
        </Text>
        <Text size={FONT.cardSubtitle} color={theme['c-primary-font']} numberOfLines={1}>
          {m.artist}
        </Text>
      </TouchableOpacity>
    ),
    [onOpenMv, theme]
  )

  /** 骨架：尺寸与真实卡一致，数据到位是「原地填内容」而不是整页重排（下游 :921-964） */
  const renderSkeleton = useCallback(
    (kind: 'feature' | 'song' | 'small' | 'square' | 'mv') => {
      const wide = feed.source === 'tx'
      const w =
        kind === 'feature'
          ? wide
            ? PX.rowWideW
            : PX.rowTallW
          : kind === 'song'
            ? PX.songFeature
            : kind === 'small'
              ? PX.songSmall
              : kind === 'mv'
                ? PX.mvW
                : PX.square
      const h = kind === 'feature' ? (wide ? PX.rowWideH : PX.rowTallH) : kind === 'mv' ? PX.mvH : w
      /*
        骨架圆角跟**真卡**，不跟下游骨架：下游骨架写的是 r14（`HomeFeedContent.kt:934`），
        而企鹅真卡是 r16（`:1425`）、竖卡 r10（`:1017`）—— 下游自己就骨架与真卡不一致，
        数据到位时会跳一次圆角。**这是它的已知瑕疵，我们不抄**（队长 2026-10-30 口径）。
      */
      const radius =
        kind === 'feature' ? (wide ? RADIUS.rowWideCard : RADIUS.playlistCard) : RADIUS.skeleton
      return (
        <View style={[S.itemColumn, { width: w }]}>
          <View
            style={{
              width: w,
              height: h,
              borderRadius: radius,
              backgroundColor: `${theme['c-primary-font']}1A`,
            }}
          />
          <View
            style={[
              S.skeletonBar,
              { width: w * 0.72, backgroundColor: `${theme['c-primary-font']}4D` },
            ]}
          />
        </View>
      )
    },
    [feed.source, theme]
  )

  const skeletonData = useMemo(() => [0, 1, 2, 3, 4], [])

  /**
   * 骨架行用**普通 View**，不套 `HorizontalRow`：单元数固定 5 个、不随数据变化，
   * `FlatList` 在这里只有容器测量开销（管理员 2026-10-30 采纳 @画布 的边界判定）。
   */
  const renderSkeletonRow = useCallback(
    (kind: 'feature' | 'song' | 'small' | 'square' | 'mv') => (
      <View style={[S.skeletonRow]}>
        {skeletonData.map((i) => (
          <View key={i} style={{ marginRight: scaleSizeW(PAGE.rowGap) }}>
            {renderSkeleton(kind)}
          </View>
        ))}
      </View>
    ),
    [renderSkeleton, skeletonData]
  )

  const renderSection: ListRenderItem<Section> = useCallback(
    ({ item }) => {
      switch (item.key) {
        case 'wallpaper':
          return <WallpaperCard uri={item.uri} />
        case 'feature':
          return (
            <HorizontalRow
              data={item.cards}
              keyExtractor={(c) => c.id}
              renderItem={renderFeatureCard}
              itemWidth={feed.source === 'tx' ? CARD.rowWide.width : CARD.rowTall.width}
              itemHeight={feed.source === 'tx' ? CARD.rowWide.height : CARD.rowTall.height}
            />
          )
        case 'playlists':
          return (
            <View>
              <SectionHeader
                title="推荐歌单"
                actionLabel={onOpenBoards ? '更多歌单' : undefined}
                onPressAction={onOpenBoards ? () => onOpenBoards('playlists') : undefined}
              />
              <HorizontalRow
                data={item.items}
                keyExtractor={(p) => `${p.source ?? feed.source}__${p.id}`}
                renderItem={renderPlaylist}
                itemWidth={CARD.square}
              />
            </View>
          )
        case 'boards':
          return (
            <View>
              <SectionHeader
                title="推荐榜单"
                actionLabel={onOpenBoards ? '更多榜单' : undefined}
                onPressAction={onOpenBoards ? () => onOpenBoards('boards') : undefined}
              />
              <HorizontalRow
                data={item.items.slice(0, BOARD_ROW_LIMIT)}
                keyExtractor={(b) => b.bangid}
                renderItem={renderBoard}
                itemWidth={CARD.square}
              />
            </View>
          )
        case 'newSongs':
          return (
            <View>
              <SectionHeader title="新歌速递" />
              {item.skeleton ? (
                renderSkeletonRow('song')
              ) : (
                <HorizontalRow
                  data={item.songs}
                  keyExtractor={(s) => `${s.source}__${s.meta?.songId ?? s.id}`}
                  renderItem={renderSongFeature(item.songs)}
                  itemWidth={CARD.songFeature}
                />
              )}
            </View>
          )
        case 'homeRecommend':
          return (
            <View>
              <SectionHeader title="主页推荐" />
              {item.skeleton ? (
                renderSkeletonRow('small')
              ) : (
                <HorizontalRow
                  data={item.songs}
                  keyExtractor={(s) => `${s.source}__${s.meta?.songId ?? s.id}`}
                  renderItem={renderSongSmall(item.songs)}
                  itemWidth={CARD.songSmall}
                />
              )}
            </View>
          )
        case 'newAlbums':
          return (
            <View>
              <SectionHeader title="新专辑" />
              {item.skeleton ? (
                renderSkeletonRow('song')
              ) : (
                <HorizontalRow
                  data={item.items}
                  keyExtractor={(a) => a.id}
                  renderItem={renderAlbum}
                  itemWidth={CARD.songFeature}
                />
              )}
            </View>
          )
        case 'kugouRecommend':
          return (
            <View>
              <SectionHeader title="歌曲推荐" />
              {item.skeleton ? (
                renderSkeletonRow('small')
              ) : (
                <HorizontalRow
                  data={item.songs}
                  keyExtractor={(s) => `${s.source}__${s.meta?.songId ?? s.id}`}
                  renderItem={renderSongSmall(item.songs)}
                  itemWidth={CARD.songSmall}
                />
              )}
            </View>
          )
        case 'artists':
          return (
            <View>
              <SectionHeader title="热门歌手" />
              {/* 两列一组，单元宽 = artistUnit（下游 :807-832） */}
              <HorizontalRow
                data={chunk2(item.items)}
                keyExtractor={(_, i) => `col${i}`}
                renderItem={renderArtistColumn}
                itemWidth={CARD.artistUnit}
                gap={8}
              />
            </View>
          )
        case 'mvs':
          return (
            <View>
              <SectionHeader title="MV 精选" />
              {item.skeleton ? (
                renderSkeletonRow('mv')
              ) : (
                <HorizontalRow
                  data={item.items}
                  keyExtractor={(m) => m.id}
                  renderItem={renderMv}
                  itemWidth={CARD.mv}
                  itemHeight={PX.mvH}
                />
              )}
            </View>
          )
        case 'skeleton':
          return renderSkeletonRow(item.kind)
        default:
          return null
      }
    },
    [
      feed.source,
      onOpenBoards,
      renderAlbum,
      renderArtistColumn,
      renderBoard,
      renderFeatureCard,
      renderMv,
      renderPlaylist,
      renderSkeletonRow,
      renderSongFeature,
      renderSongSmall,
    ]
  )

  /** 顶栏单个动作：只渲染上游有实现的三个（`analytics` / `download` / `settings`） */
  const renderTopBarAction = useCallback(
    (id: HomeTopBarActionId) => {
      const iconColor = theme['c-primary-font']
      switch (id) {
        case 'analytics':
          if (!onOpenAnalytics) return null
          return (
            <TouchableOpacity
              key={id}
              activeOpacity={0.7}
              onPress={onOpenAnalytics}
              style={S.topBarBtn}
            >
              {/* 下游矢量图直接移植（@画布 2026-10-30 的 `SvgIcon` `analytics-trend`），不是找相近图标顶替 */}
              <SvgIcon name="analytics-trend" size={22} color={iconColor} />
            </TouchableOpacity>
          )
        case 'download':
          if (!onOpenDownloads) return null
          return (
            <TouchableOpacity
              key={id}
              activeOpacity={0.7}
              onPress={onOpenDownloads}
              style={S.topBarBtn}
            >
              <Icon name="download-2" size={22} color={iconColor} />
            </TouchableOpacity>
          )
        case 'settings':
          if (!onOpenSettings) return null
          return (
            <TouchableOpacity
              key={id}
              activeOpacity={0.7}
              onPress={onOpenSettings}
              style={S.topBarBtn}
            >
              <Icon name="setting" size={22} color={iconColor} />
            </TouchableOpacity>
          )
        // `random` / `ai` / `source`：上游无任何实现（见 D-3），不渲染、也不拿别的图标顶替
        default:
          return null
      }
    },
    [onOpenAnalytics, onOpenDownloads, onOpenSettings, theme]
  )

  return (
    <>
      <StatusBar />
      <View
        style={[
          S.container,
          { paddingTop: statusBarHeight, backgroundColor: theme['c-main-background'] },
        ]}
      >
        {/*
          顶栏（下游 `DashboardHomeScreen.kt:88-179`）：标题 + 可排序/可隐藏的动作。
          只渲染**上游真有页面且有图标资源**的两个：下载 / 设置（`selection.json` 实读：`download-2`、`setting`）。
          `analytics` 有页面（`navigation.ts:876`）但无统计图标 → 不渲染；`random` / `ai` / `source` 上游无实现 → 不渲染。
        */}
        {onOpenAnalytics || onOpenDownloads || onOpenSettings ? (
          <View style={S.topBar}>
            {/* 侧边栏入口：只在有抽屉的壳（样式三）里出现，样式四双 Dock 壳/横屏它自己返回 null */}
            <DrawerMenuButton />
            <Text style={S.topBarTitle} size={20} color={theme['c-primary-font']} numberOfLines={1}>
              {t('bottom_nav_home')}
            </Text>
            {topBarActions.visible.map(renderTopBarAction)}
          </View>
        ) : null}
        {/* 平台胶囊：整页第一项（下游 `HomeFeedContent.kt:589-614`），大胶囊包小胶囊，长按刷新该平台 */}
        <View style={S.chipsWrap}>
          <View style={[S.chipsPill, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}>
            {sources.map(({ id, label }) => {
              const selected = id === source
              return (
                <TouchableOpacity
                  key={id}
                  activeOpacity={0.8}
                  onPress={() => setSource(id)}
                  onLongPress={() => handleLongPressChip(id, label)}
                  delayLongPress={400}
                  style={[
                    S.chip,
                    { backgroundColor: selected ? theme['c-content-background'] : 'transparent' },
                  ]}
                >
                  <Text size={FONT.cardTitle + 1} color={theme['c-primary-font']}>
                    {label}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>
        </View>

        <FlatList
          data={sections}
          /**
           * key 必须带序号：首帧骨架会同时 push 两条 `key: 'skeleton'`（第一排 + 推荐歌单），
           * 只用 `s.key` 会撞成重复 key —— React 会告警，且两条骨架里可能少画一条。
           */
          keyExtractor={(s, i) => `${s.key}-${i}`}
          renderItem={renderSection}
          contentContainerStyle={[S.listContent, { paddingBottom: safeBottom }]}
          ItemSeparatorComponent={() => <View style={{ height: scaleSizeH(PAGE.sectionGapV) }} />}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          initialNumToRender={4}
          maxToRenderPerBatch={3}
          windowSize={5}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[theme['c-primary']]}
              tintColor={theme['c-primary']}
            />
          }
        />
      </View>
      {/* 歌单详情覆盖层：本页内铺开、返回收起（上游既有方案） */}
      {openPlaylist ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            { zIndex: 2, backgroundColor: theme['c-main-background'] },
          ]}
        >
          <SonglistDetail
            info={openPlaylist}
            onBack={() => setOpenPlaylist(null)}
            initialScrollToInfo={null}
          />
        </View>
      ) : null}
      {/* 卡内页：第一排单曲卡 / 榜单卡在本页铺开（下游原地压栈开详情，语义等价） */}
      {detail ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            { zIndex: 2, backgroundColor: theme['c-main-background'], paddingTop: statusBarHeight },
          ]}
        >
          <View style={S.detailHeader}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setDetail(null)}
              style={S.detailBack}
            >
              <Icon name="chevron-left" size={20} color={theme['c-primary-font']} />
            </TouchableOpacity>
            <View style={S.detailTitles}>
              <Text size={16} color={theme['c-primary-font']} numberOfLines={1}>
                {detail.title}
              </Text>
            </View>
          </View>
          {/*
            头图区：此前卡内页只有一行标题 + 播放全部，用户判为「做一半」。
            补上封面 / 歌曲数 / 播放全部三件，形态对齐 `SonglistDetail` 的头部。
          */}
          <View style={S.detailHead}>
            <View style={S.detailCoverWrap}>
              <Cover
                url={detail.cover}
                w={scaleSizeW(96)}
                h={scaleSizeW(96)}
                radius={RADIUS.playlistCard}
              />
            </View>
            <View style={S.detailHeadInfo}>
              <View>
                <Text size={13} color={theme['c-primary-font']} numberOfLines={1}>
                  {detail.subtitle}
                </Text>
                <Text
                  size={11}
                  color={theme['c-primary-font']}
                  numberOfLines={2}
                  style={{ marginTop: 4 }}
                >
                  {detail.songs
                    .slice(0, 3)
                    .map((s) => s.name)
                    .join(' / ')}
                </Text>
              </View>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => void playSongs(detail.songs, 0)}
                style={[
                  S.playAllBtn,
                  { backgroundColor: theme['c-primary'], alignSelf: 'flex-start' },
                ]}
              >
                <Icon name="play" size={14} color={theme['c-primary-font']} />
                <Text size={13} color={theme['c-primary-font']} style={{ marginLeft: 6 }}>
                  播放全部
                </Text>
              </TouchableOpacity>
            </View>
          </View>
          <FlatList
            data={detail.songs}
            keyExtractor={(s, i) => `${s.source}__${s.meta?.songId ?? s.id}__${i}`}
            contentContainerStyle={{ paddingBottom: safeBottom }}
            initialNumToRender={12}
            windowSize={7}
            renderItem={({ item, index }) => (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => void playSongs(detail.songs, index)}
                style={S.detailSongRow}
              >
                <Text style={S.songIndex} size={12} color={theme['c-primary-font']}>
                  {index + 1}
                </Text>
                <View style={S.detailSongCover}>
                  <Cover
                    url={item.meta?.picUrl ?? undefined}
                    w={scaleSizeW(40)}
                    h={scaleSizeW(40)}
                    radius={scaleSizeW(6)}
                  />
                </View>
                <View style={S.songInfo}>
                  <Text size={14} color={theme['c-primary-font']} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text size={11} color={theme['c-primary-font']} numberOfLines={1}>
                    {item.singer}
                  </Text>
                </View>
              </TouchableOpacity>
            )}
          />
        </View>
      ) : null}
    </>
  )
}

/**
 * 封面：**没有 url 或加载失败 → 应用自己的图标兜底**（下游 `AppIconFallbackCover`，
 * `OnlineBoardsScreen.kt:2679-2682` 调用点、`:2716` 定义；`HomeFeedContent.kt:1501-1518` 同一套思路）。
 *
 * 2026-10-30 起不再退成主题色块 —— 之前 D-6 记的是「上游没有 app 图标位图」，其实
 * `components/common/AppLogo` 就是应用自己那枚图标（还能跟着设置里的自定义图标走），
 * 所以按规矩 11「不许拿语义相近的图标顶替」的正确解法是用它，而不是画个色块。
 *
 * 加载失败也走这条路：`Image` 自己会画 LX 占位块，那是「图源坏了」的提示，不是卡片该有的样子。
 */
const Cover = memo(
  ({ url, w, h, radius }: { url?: string; w: number; h: number; radius: number }) => {
    const theme = useTheme()
    const [failed, setFailed] = useState(false)
    // 换 url 时重置失败态，否则一张坏图会让这张卡永久停在占位
    useEffect(() => {
      setFailed(false)
    }, [url])
    if (!url || failed)
      return (
        <View
          style={{
            width: w,
            height: h,
            borderRadius: radius,
            backgroundColor: theme['c-primary-background'],
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <AppLogo size={Math.min(w, h) * 0.62} />
        </View>
      )
    return (
      <Image
        url={url}
        onError={() => setFailed(true)}
        style={{ width: w, height: h, borderRadius: radius }}
      />
    )
  }
)

/**
 * 「首页展示图片」卡（下游 `HomeFeatureWallpaperCard`，`DashboardHomeComponents.kt:98-124`）：
 * 满宽、180dp 高、圆角 18、`Crop` + 顶部对齐（长图从顶部裁，不居中裁）。
 *
 * 放在**列表里**而不是固定在页面顶部，是下游 2026-10-13 的刻意改动（`HomeFeedContent.kt:617`）：
 * 否则 180dp 会长期占掉首屏。这里照抄这个语义 —— 它是 `sections` 的第一项，会随内容滚走。
 * URI 为空时调用方根本不会 push 这一项，所以这里不做空态。
 */
const WallpaperCard = memo(({ uri }: { uri: string }) => (
  <View style={{ paddingHorizontal: scaleSizeW(PAGE.paddingH) }}>
    <Image
      url={uri}
      resizeMode="cover"
      style={{
        width: '100%',
        height: scaleSizeH(WALLPAPER.height),
        borderRadius: scaleSizeW(WALLPAPER.radius),
      }}
    />
  </View>
))

/**
 * 未做到的部分（明确欠债，每项都指到下游行号）：
 *
 * D-1（部分完成）第一排单曲卡点击现在**在本页铺开本卡歌单页**（`detail` 状态 + 播放全部 + 单曲直点），
 *     与下游 `HomeFeedContent.kt:357-376` 的交互一致；差的是下游那个页是**独立临时歌单详情**、
 *     带虚拟 id `feedcard:<平台>:<标签>` 的队列来源章（长按迷你播放器能跳回本卡），上游没有这层身份，
 *     队列来源仍是「试听列表」。
 * D-2（部分完成）榜单卡点击现在**先取榜歌曲、再在本页铺开**（下游 `:393-429` 是原地压栈开详情）；
 *     差的是详情页的音质徽章（下游把 `LxOnlineSong.qualities` 写进 `onlineListQuality`，上游列表只显示名/歌手）。
 * D-3 顶栏：下游 `DashboardHomeScreen.kt:88-179` 有小标题栏 + 6 个可排序可隐藏动作（随机 50 首 / 听歌统计 /
 *     听歌助手 / 下载 / 设置 / 音源管理）。上游这些页面入口分散，本轮只留平台胶囊，动作接线交 @画布 / @设置。
 * D-6 封面兜底：下游无封面时用应用图标（`HomeFeedContent.kt:1501-1518` 进程级栅格化一次），
 *     上游先退成主题色块，未接 app 图标位图。
 * D-7 歌手/专辑/MV 的下钻入口以 `onOpenXxx` 回调形式留出。**卡片类型已带 `source`**
 *     （`ArtistCard` / `AlbumCard` / `MvCard`，缺 source 时 `ArtistDetail/index.tsx:46-49` 会取错句柄，
 *     企鹅歌手会走 `id` 而不是 `mid`）；透传由 @Dock 在 `Content.tsx` 落，宿主未接线前点击无响应。
 * D-8 **MV 点击永远不会有反应，这不是「待接线」**：`navigation.ts` 的 `push*` 全清单
 *     （`:151/286/320/425/594/629/722/782/831/876/921/972`）**没有 MV 详情页**，
 *     要支持得新做一个页面，量级与「接一行回调」完全不同 —— 按「上游无该页面」交验收。
 */
export default memo(HomePage)
