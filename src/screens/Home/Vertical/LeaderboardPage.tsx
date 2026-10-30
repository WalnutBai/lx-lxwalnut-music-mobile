/**
 * 样式四「榜单」页 —— 按下游 `ui/online/OnlineBoardsScreen.kt`（2752 行）同步（2026-10-30）
 *
 * ## 与旧版的根本差别（旧版 638 行 → 本版）
 * 旧版是「单列表：精选 3 卡 + 更多榜单行卡」。下游是**双页签 + 平台分组栅格 + 歌单广场**：
 * 大标题/副题（固定不动）→ 一枚胶囊里的「榜单 / 歌单」+ 平台胶囊（跟着列表滚，不吸顶）
 * → 榜单页签：平台分组 + 3 列方格；歌单页签：排序 + 分类（同一胶囊）+ 3 列歌单网格 + 分类弹窗。
 *
 * ## 下游对应行（只列关键锚点，完整规格见 `.workbuddy/memory/域-榜单.md`）
 * - 固定顶栏（标题 24sp + 副题 13sp）      `OnlineBoardsScreen.kt:1425-1585`
 * - Tab + 平台胶囊并排、进列表第一项（不吸顶） `:1696-1741`
 * - 平台条横滑、圆角挂内层                    `:1718-1738`
 * - 榜单分组 3 列栅格                        `:2190-2243`、`:2731-2751`
 * - 歌单页签排序+分类同壳                    `:2059-2108`
 * - 分类弹窗                                 `:2349-2395`
 * - 下拉刷新（400ms 启动窗口 + busy 落定 + 8s 超时） `:1655-1683`
 * - 分组表（平台官方分类）                   `OnlineBoardService.kt:219-266` → `./leaderboardGroups.ts`
 * - 详情：榜单走既有 `Views/Leaderboard/MusicList`；歌单走既有 `SonglistDetail`
 *   （下游统一复用 `PlaylistDetailScreen`，`:1380-1415`；上游等价物是两个，管理员已定「复用现有、不改造」）
 *
 * ## 明确的偏差（管理员 2026-10-30 判定，不许当成「已 1:1」报）
 * 1. 汽水不做（上游无此源）；插件平台项本轮不做（`mf:` 能力探测面未对齐）——见文档 §9。
 * 2. 平台胶囊/分组标题/分类文案暂用中文字面量，等设置域补 `src/lang/*.json` 键后替换（跨域交接）。
 * 3. 快照键 `@boards_covers__` / `@plaza_state__` 按仓管提案命名，待其登记进 `config/constant.ts` 后改引用常量。
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BackHandler,
  Dimensions,
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type ListRenderItem,
} from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import leaderboardState, { type BoardItem } from '@/store/leaderboard/state'
import musicSdk from '@/utils/musicSdk'
import { getBoardsList, getListDetail } from '@/core/leaderboard'
import { getList as getSonglistPage, getTags as getSonglistTags } from '@/core/songlist'
import type { ListInfo, ListInfoItem, TagInfo } from '@/store/songlist/state'
import { getData, saveData } from '@/plugins/storage'
import { createStyle } from '@/utils/tools'
import { scaleSizeW } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import StatusBar from '@/components/common/StatusBar'
import SectionHeader from '@/components/section/SectionHeader'
import DrawerMenuButton from './DrawerMenuButton'
import { FONT, PAGE } from '@/theme/sectionMetrics'
import MusicList, { type MusicListType } from '@/screens/Home/Views/Leaderboard/MusicList'
import SonglistDetail from '@/screens/SonglistDetail'
import { storageDataPrefix } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { fetchBoardCovers } from './boardCovers'
import { buildBoardGroups } from './leaderboardGroups'

/* ────────────────────────────── 常量 ────────────────────────────── */

const TABS = [
  { id: 'boards', name: '榜单' },
  { id: 'playlists', name: '歌单' },
] as const
type TabId = (typeof TABS)[number]['id']

/** 平台顺序按下游 `OnlineBoardsScreen.kt:320-326`：企鹅/网易/酷狗/酷我/咪咕 */
const BOARD_SOURCES = [
  { id: 'tx', name: '企鹅' },
  { id: 'wy', name: '网易' },
  { id: 'kg', name: '酷狗' },
  { id: 'kw', name: '酷我' },
  { id: 'mg', name: '咪咕' },
] as const
type SourceId = (typeof BOARD_SOURCES)[number]['id']

/** 快照键：引用仓管登记在 `config/constant.ts:99/:101` 的常量（拼接方式 `前缀 + source`，与低层约定一致） */
const BOARD_COVERS_KEY = storageDataPrefix.boardCovers
const PLAZA_STATE_KEY = storageDataPrefix.plazaState

/** 每行卡片数（下游 `chunked(3)`，`:1602`、`:2731-2751`） */
const COLUMNS = 3

/** 会话级封面内存镜像：切平台同一帧就有图，不闪图标兜底帧（下游 `:407-412` 同理） */
const coversMemory = new Map<string, Record<string, string>>()
/** 会话级广场快照镜像 */
const plazaMemory = new Map<string, PlazaCache>()
/** 每平台每次会话最多补一次封面（下游 `:150-157`） */
const coverRefreshAttempted = new Set<string>()
/** 每首歌封面缓存，避免反复为同一榜单拉整榜（下游 `:419-425` 的第 2 级兜底） */
const firstSongCoverCache = new Map<string, string>()

const availableBoardSources = BOARD_SOURCES.filter((s) =>
  // leaderboardState.sources 是运行时可用源清单（`store/leaderboard/state.ts:48-51`）
  leaderboardState.sources.includes(s.id as LX.OnlineSource)
)
/** 五平台全不可用时退回全表，避免整页空白（正常情况下不会走到） */
const boardSources = availableBoardSources.length ? availableBoardSources : [...BOARD_SOURCES]

/** 歌单广场平台：需要该源有 `songList.getList`（下游汽水不做，管理员已定） */
const plazaSources = boardSources.filter((s) => {
  // musicSdk 的联合类型未收录全部平台键（bilibili/qs 亦然），这里断言到可索引形态再探测能力
  const sdk = (musicSdk as any)[s.id]
  return typeof sdk?.songList?.getList === 'function'
})

/** 某平台的排序表（`musicSdk` 各平台 `songList.js` 里的 `sortList`，下游对应 `plazaService.sorts`） */
const sortsOf = (source: SourceId): Array<{ id: string; name: string }> => {
  const sdk = (musicSdk as any)[source]
  const list = sdk?.songList?.sortList
  if (!Array.isArray(list)) return []
  return list.map((item: any) => ({ id: String(item.id), name: String(item.name) }))
}

/* ────────────────────────────── 缓存 ────────────────────────────── */

interface PlazaCache {
  sortId: string
  tagId: string | null
  tagName: string
  tagSet: TagInfo | null
  items: ListInfoItem[]
  page: number
  hasMore: boolean
}

const readCovers = async (source: string): Promise<Record<string, string> | null> => {
  try {
    const parsed = await getData<[string, string][]>(BOARD_COVERS_KEY + source)
    if (!Array.isArray(parsed) || !parsed.length) return null
    const record: Record<string, string> = {}
    for (const [id, url] of parsed) if (url) record[id] = url
    return Object.keys(record).length ? record : null
  } catch {
    return null
  }
}

const writeCovers = async (source: string, covers: Record<string, string>) => {
  try {
    await saveData(BOARD_COVERS_KEY + source, Object.entries(covers))
  } catch {
    // 落盘失败不影响内存态：下次进页退化为重新补图
  }
}

const readPlaza = async (source: string): Promise<PlazaCache | null> => {
  try {
    const parsed = await getData<PlazaCache>(PLAZA_STATE_KEY + source)
    if (!parsed || !Array.isArray(parsed.items)) return null
    return {
      sortId: parsed.sortId ?? '',
      tagId: parsed.tagId ?? null,
      tagName: parsed.tagName ?? '',
      tagSet: parsed.tagSet ?? null,
      items: parsed.items,
      page: parsed.page || 1,
      hasMore: !!parsed.hasMore,
    }
  } catch {
    return null
  }
}

const writePlaza = async (source: string, cache: PlazaCache) => {
  try {
    await saveData(PLAZA_STATE_KEY + source, cache)
  } catch {
    // 同上：快照只是加速，不是正确性依赖
  }
}

/* ────────────────────────────── 行模型 ────────────────────────────── */

type Row =
  | { key: string; type: 'section'; title: string; trailing: string }
  | { key: string; type: 'boards'; cards: BoardItem[] }
  | { key: string; type: 'playlists'; cards: ListInfoItem[] }
  | { key: string; type: 'empty'; text: string }
  | { key: string; type: 'loading' }
  | { key: string; type: 'more'; busy: boolean }

/* ────────────────────────────── 小组件 ────────────────────────────── */

/**
 * 胶囊（Tab / 平台 / 排序 / 分类共用）。
 *
 * **必须内容宽，不能固定宽。** 2026-10-30 用户报「企鹅、网易、酷狗、酷我那一排被截断、圆点被砍成平口」，
 * 根因就是这里原来是 `width: scaleSizeW(64)` 写死：4 颗 64 = 256dp，加上 gap 与内距约 274dp，
 * 而 360dp 屏扣除 Tab 胶囊与页面边距后只剩 ~260dp ⇒ 最后一颗被 `platformShell.overflow:'hidden'` 硬裁。
 * 下游 `WalnutMiuixChip` 是**内容宽**（`WalnutMiuixSurfaces.kt:393` 左右内距 14、`:378` 全圆角 999）。
 *
 * 宽度算式（改样式前先算，这次就是没算才被裁）：
 * - 360dp 屏：页面水平 12×2 = 24，Tab 胶囊 ≈ 2 字 26 + 14×2 = 54 + 外壳内距 6 ≈ 60，行间 gap 8
 *   ⇒ 平台壳可用 ≈ 360 − 24 − 60 − 8 = **268dp**；
 * - 411dp 屏：可用 ≈ **319dp**；
 * - 4 颗两字胶囊内容宽 ≈ (26 + 28) = 54 each，加 gap 4×3 = 12、外壳内距 6 ⇒ **234dp < 268** ⇒ 不裁切；
 * - 五平台（含咪咕）≈ 292dp，360dp 屏仍略超 ⇒ 保留横滑兜底，但不硬裁。
 */
const Pill = memo(
  ({ name, selected, onPress }: { name: string; selected: boolean; onPress: () => void }) => {
    const theme = useTheme()
    return (
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={onPress}
        style={[
          styles.pill,
          {
            backgroundColor: selected
              ? theme['c-content-background']
              : theme['c-primary-light-700-alpha-500'],
          },
        ]}
      >
        <Text
          size={13}
          numberOfLines={1}
          color={selected ? theme['c-font'] : theme['c-font-label']}
        >
          {name}
        </Text>
      </TouchableOpacity>
    )
  }
)

/** 3 列方格卡（下游 `PlaylistGridCard`，`OnlineBoardsScreen.kt:2582-2637`） */
const GridCard = memo(
  ({
    name,
    cover,
    playCount,
    width,
    onPress,
  }: {
    name: string
    cover?: string
    playCount?: string
    width: number
    onPress: () => void
  }) => {
    const theme = useTheme()
    return (
      <TouchableOpacity activeOpacity={0.78} onPress={onPress} style={{ width }}>
        <View
          style={[
            styles.cardCover,
            { width, height: width, backgroundColor: theme['c-primary-light-700-alpha-500'] },
          ]}
        >
          {cover ? (
            <Image url={cover} style={{ width: '100%', height: '100%' }} />
          ) : (
            // 封面三级兜底第 3 级：主题色块 + 名称前两字（下游退 APP 图标，见偏差说明）
            <Text size={16} color={theme['c-primary-font-active']}>
              {name.slice(0, 2)}
            </Text>
          )}
          {playCount ? (
            <View style={styles.playCountBadge}>
              <Text size={11} color="#FFFFFF" numberOfLines={1}>
                {playCount}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          size={FONT.cardTitle}
          color={theme['c-font']}
          numberOfLines={2}
          style={styles.cardName}
        >
          {name}
        </Text>
      </TouchableOpacity>
    )
  }
)

const EmptyState = memo(({ text, onRetry }: { text: string; onRetry: () => void }) => {
  const theme = useTheme()
  const t = useI18n()
  return (
    <View style={styles.emptyBox}>
      <Text size={14} color={theme['c-font-label']}>
        {text}
      </Text>
      <TouchableOpacity activeOpacity={0.7} onPress={onRetry} style={styles.emptyRetry}>
        <Text size={14} color={theme['c-primary-font-active']}>
          {t('setting_equalizer_retry')}
        </Text>
      </TouchableOpacity>
    </View>
  )
})

/** 分类弹窗（下游 `:2349-2395`：全部 / 热门标签 / 各分类，行内 FlowRow 等价于 flexWrap） */
interface DialogTag {
  id?: string | number
  name?: string
}

const TagDialog = memo(
  ({
    groups,
    tagId,
    onPick,
    onDismiss,
  }: {
    groups: Array<{ label: string; tags: DialogTag[] }>
    tagId: string | null
    onPick: (tag: { id: string; name: string } | null) => void
    onDismiss: () => void
  }) => {
    const theme = useTheme()
    return (
      /*
        必须用 RN `Modal`，不能用页内绝对定位层。
        Dock 现在切到 `floating`（`dockVariant.ts:31`）是 `Content.tsx` 那一层的 `zIndex: 50` 浮层，
        而本页是它的**子级/兄弟页面**——页内 `zIndex: 20` 的遮罩永远压不住它，
        表现出来就是"打开分类弹窗，底栏浮在弹窗上面"。
        `Modal` 由系统窗口承接，天然在所有页面层之上；代价是没有下游那套上滑动画
        （RN 无等价 Sheet），这里用 `fade`，已记入偏差清单。
      */
      <Modal visible transparent animationType="fade" onRequestClose={onDismiss}>
        <View style={styles.dialogMask}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onDismiss} />
          <View style={[styles.dialogCard, { backgroundColor: theme['c-content-background'] }]}>
            <Text size={16} color={theme['c-font']}>
              全部分类
            </Text>
            <FlatList
              data={groups}
              keyExtractor={(item) => item.label}
              style={styles.dialogList}
              // 分类弹窗层数很少（≤10 组），不需要虚拟化调参
              renderItem={({ item }) => (
                <View style={styles.dialogGroup}>
                  <Text size={13} color={theme['c-font-label']} style={styles.dialogGroupTitle}>
                    {item.label}
                  </Text>
                  <View style={styles.dialogChips}>
                    {item.tags.map((tag) => {
                      const id = String(tag.id ?? '')
                      const name = String(tag.name ?? '')
                      const selected = id === '' ? tagId == null : tagId === id
                      return (
                        <TouchableOpacity
                          key={`${item.label}_${id}`}
                          activeOpacity={0.75}
                          onPress={() => onPick(id === '' ? null : { id, name })}
                          style={[
                            styles.dialogChip,
                            {
                              backgroundColor: selected
                                ? theme['c-primary-light-700-alpha-500']
                                : theme['c-content-background'],
                              borderColor: selected ? 'transparent' : theme['c-border-background'],
                            },
                          ]}
                        >
                          <Text
                            size={13}
                            color={
                              selected ? theme['c-primary-font-active'] : theme['c-font-label']
                            }
                          >
                            {name}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>
                </View>
              )}
            />
          </View>
        </View>
      </Modal>
    )
  }
)

/** 榜单详情覆盖层：复用既有 `Views/Leaderboard/MusicList`（不改造），顺带回填榜首曲封面 */
const BoardDetailOverlay = memo(
  ({
    source,
    id,
    name,
    platformName,
    onBack,
    onFirstSongCover,
  }: {
    source: SourceId
    id: string
    name: string
    platformName: string
    onBack: () => void
    onFirstSongCover: (source: SourceId, bangid: string, pic: string) => void
  }) => {
    const theme = useTheme()
    const t = useI18n()
    const statusBarHeight = useStatusbarHeight()
    const listRef = useRef<MusicListType>(null)

    useEffect(() => {
      void listRef.current?.loadList(source as LX.OnlineSource, id)
      // 「零请求回填」（下游 `:834-858`）：详情本来就要拉整榜，顺手读榜首曲封面
      const bangid = id.split('__')[1] ?? ''
      if (!bangid) return
      const cacheKey = `${source}__${bangid}`
      if (firstSongCoverCache.has(cacheKey)) return
      void getListDetail(id, 1)
        .then((detail) => {
          const pic = detail.list[0]?.meta?.picUrl ?? ''
          firstSongCoverCache.set(cacheKey, pic)
          if (pic) onFirstSongCover(source, bangid, pic)
        })
        .catch(() => {
          // 失败保持空缓存：与下游同口径，不反复重试打接口
        })
    }, [id, source, onFirstSongCover])

    useEffect(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        onBack()
        return true
      })
      return () => sub.remove()
    }, [onBack])

    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-main-background'] }]}>
        <View style={[styles.detailHeader, { paddingTop: statusBarHeight + 6 }]}>
          <TouchableOpacity style={styles.detailBackBtn} activeOpacity={0.7} onPress={onBack}>
            <Icon name="chevron-left" size={20} color={theme['c-font']} />
          </TouchableOpacity>
          <View style={styles.detailTitleBox}>
            <Text size={20} numberOfLines={1} color={theme['c-font']}>
              {name}
            </Text>
            <Text size={11} color={theme['c-font-label']}>
              {platformName} · {t('bottom_nav_top')}
            </Text>
          </View>
        </View>
        <View style={styles.detailList}>
          <MusicList ref={listRef} />
        </View>
      </View>
    )
  }
)

/* ────────────────────────────── 主页面 ────────────────────────────── */

/** 「更多歌单 / 更多榜单」跨页投递：首页点了哪个入口，就落在对应页签（下游 `HomeFeedContent.kt:675/698`）。 */
interface LeaderboardPageProps {
  /** 外部请求的页签；消费一次后由 `onRequestedTabHandled` 清空，避免常驻组件反复命中。 */
  requestedTab?: TabId
  onRequestedTabHandled?: () => void
}

export default memo(({ requestedTab, onRequestedTabHandled }: LeaderboardPageProps = {}) => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  /*
    底部让位：唯一出口是 Dock 域的 `useBottomDockSafePadding()`（管理员 2026-10-30 定源，
    其余域只消费）。下游同处是 `contentPadding = bottomDockSafePadding()`（`OnlineBoardsScreen.kt:1692`）。
    ⚠️ 它必须走**内联 style**，不能塞进 `createStyle` —— 后者会对 paddingBottom 再 scale 一次。
  */
  const dockSafeBottom = useBottomPlayerSafePadding()
  /*
    滚动折叠（X3）的接线：本页只有**一个**纵向滚动面（页面级 FlatList），所以一行足够。
    折叠状态由 Dock 一侧的 `DockCompactProvider` 持有（谁拥有结构谁提供状态），页面只转发。
    分类弹窗里那个 FlatList **故意不接** —— 它是 Modal 里高度受限的内嵌滚动，
    用户滑两行就会把 Dock 折起来，那属于错误行为，不是取舍（见 `useDockCompact.tsx` 的排除项）。
  */
  // Dock 折叠已删除（2026-10-30），原先为折叠接的 onScroll 转发一并移除

  const [topTab, setTopTab] = useState<TabId>('boards')
  const [source, setSource] = useState<SourceId>(() => boardSources[0].id)
  const [reloadTick, setReloadTick] = useState(0)

  // 榜单
  const [boards, setBoards] = useState<BoardItem[]>([])
  const [covers, setCovers] = useState<Record<string, string>>({})
  const [boardsFailed, setBoardsFailed] = useState(false)
  const [boardsLoading, setBoardsLoading] = useState(true)

  // 歌单广场
  const [sorts, setSorts] = useState<Array<{ id: string; name: string }>>([])
  const [plazaSortId, setPlazaSortId] = useState('')
  const [tagSet, setTagSet] = useState<TagInfo | null>(null)
  const [tagId, setTagId] = useState<string | null>(null)
  const [tagName, setTagName] = useState('')
  const [plazaItems, setPlazaItems] = useState<ListInfoItem[]>([])
  const [plazaPage, setPlazaPage] = useState(1)
  const [plazaHasMore, setPlazaHasMore] = useState(false)
  const [plazaFailed, setPlazaFailed] = useState(false)
  const [plazaLoading, setPlazaLoading] = useState(false)
  const [tagDialogVisible, setTagDialogVisible] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  // 详情
  const [boardDetail, setBoardDetail] = useState<{
    source: SourceId
    id: string
    name: string
  } | null>(null)
  const [playlistDetail, setPlaylistDetail] = useState<ListInfoItem | null>(null)

  /**
   * 外部投递的页签（首页「更多歌单 / 更多榜单」）——**必须放在详情状态声明之后**：
   * 消费时要把页内详情一并收起，否则用户正停在某个榜单详情里点首页入口，页签换了但被详情覆盖层挡着，
   * 表现就是「点了没反应」（详情是页内状态、不是路由，换页签不会自动退出它）。
   * 用一次性投递 + 消费回调而不是 `initialTab`：本页在 Dock 外壳里常驻，
   * 初始化器只读第一次，第二次投递永远没人读（下游用可重复消费的 Compose 状态，`OnlineBoardsScreen.kt:159-180`、`:343-351`）。
   */
  useEffect(() => {
    if (!requestedTab) return
    setBoardDetail(null)
    setPlaylistDetail(null)
    setTopTab(requestedTab)
    onRequestedTabHandled?.()
  }, [requestedTab, onRequestedTabHandled])

  /** 竞态守卫：异步回写前比对当前平台，旧平台结果直接丢弃（下游翻页归属校验 `:939-952` 的同源做法） */
  const sourceRef = useRef(source)
  useEffect(() => {
    sourceRef.current = source
  }, [source])

  const platformName = useMemo(
    () => boardSources.find((item) => item.id === source)?.name ?? '',
    [source]
  )

  /*
    「本次重跑要跳过快照」的两个一次性标记。
    为什么必须有：下拉刷新只删内存镜像的话，`readCovers` / `readPlaza` 还会从**磁盘**读到旧快照
    立刻 return —— 表现就是「下拉了但内容没变」，用户眼里等于刷新没反应。
    下游为此专门有 `boardsForceReload`（`OnlineBoardsScreen.kt:382-384`、`:639-649`）：
    手动刷新时**跳过快照**，且该标记只消费一次。
    分开两个 ref 而不是一个：榜单与广场两个 effect 不一定同时跑（歌单页签下榜单 effect 也跑），
    共用一个会被先跑的那个消费掉。
  */
  const forceBoardsReload = useRef(false)
  const forcePlazaReload = useRef(false)

  /* ── 榜单列表 + 封面（切平台 / 手动刷新时重跑） ── */
  useEffect(() => {
    let stale = false
    setBoardsLoading(true)
    setBoardsFailed(false)

    const memoryCovers = coversMemory.get(source)
    if (memoryCovers) setCovers(memoryCovers)

    void (async () => {
      // 手动下拉刷新的一次性指令：连**榜单表本身**也要重拉，否则 core 的 store 缓存会照旧返回
      const skipSnapshot = forceBoardsReload.current
      forceBoardsReload.current = false
      try {
        let list: BoardItem[]
        if (skipSnapshot) {
          // 刷新路径直接打接口、绕过 `getBoardsList` 的 store 缓存（只读 SDK，不写 store、不动数据域）
          const board = await ((musicSdk as any)[source]?.leaderboard?.getBoards() as Promise<{
            list: BoardItem[]
          }>)
          if (!board?.list?.length) throw new Error('boards empty')
          list = board.list
        } else {
          list = await getBoardsList(source as LX.OnlineSource)
        }
        if (stale) return
        setBoards(list)
      } catch {
        if (!stale) {
          setBoardsFailed(true)
          setBoardsLoading(false)
        }
        return
      }
      if (stale) return
      setBoardsLoading(false)

      // 封面：内存 → 磁盘快照 → 缺图才联网。三档都不动接口（下游 `:407-412`、`:516-542`）
      // 但**手动下拉刷新时三档快照全部跳过**，否则刷新看起来没反应（见 forceBoardsReload 注释）
      if (!skipSnapshot) {
        const cachedMemory = coversMemory.get(source)
        if (cachedMemory) {
          setCovers(cachedMemory)
          return
        }
        const diskCovers = await readCovers(source)
        if (stale) return
        if (diskCovers) {
          coversMemory.set(source, diskCovers)
          setCovers(diskCovers)
          return
        }
        // 每平台每会话只补一次（刷新路径不拦，记忆已在 handleRefresh 里清掉）
        if (coverRefreshAttempted.has(source)) return
      }
      const fetched = await fetchBoardCovers(source)
      if (stale) return
      if (!fetched.size) return
      coverRefreshAttempted.add(source)
      const record: Record<string, string> = {}
      fetched.forEach((url, id) => {
        record[id] = url
      })
      coversMemory.set(source, record)
      setCovers(record)
      void writeCovers(source, record)
    })()

    return () => {
      stale = true
    }
  }, [source, reloadTick])

  /* ── 歌单广场：排序表 + 分类 + 首屏（进歌单页签 / 换平台 / 重试时重跑） ── */
  const fetchPlazaPage = useCallback(
    async (opts: {
      source: SourceId
      sortId: string
      tagId: string | null
      page: number
      force?: boolean
    }): Promise<ListInfo | null> => {
      try {
        const result = await getSonglistPage(
          opts.source as LX.OnlineSource,
          opts.tagId ?? '',
          opts.sortId,
          opts.page,
          opts.force
        )
        // 归属校验：换平台/换排序后回写的一律丢弃（下游翻页归属校验 `:939-952`）
        if (sourceRef.current !== opts.source) return null
        return result
      } catch (err: any) {
        if (sourceRef.current === opts.source) {
          console.log(
            `[歌单广场 ✗] 平台=${opts.source} 排序=${opts.sortId} 分类=${opts.tagId ?? ''} 页=${opts.page}：${err?.message}`
          )
        }
        return null
      }
    },
    []
  )

  useEffect(() => {
    if (topTab !== 'playlists') return
    let stale = false
    setPlazaLoading(true)
    setPlazaFailed(false)

    void (async () => {
      const sortList = sortsOf(source)
      if (stale) return
      setSorts(sortList)

      // 快照命中：直接渲染上次内容，不调接口（下游 `:632-649`）
      // 手动下拉刷新时**跳过**（同样只消费一次），否则「下拉了还是旧内容」
      const skipSnapshot = forcePlazaReload.current
      forcePlazaReload.current = false
      const cache = skipSnapshot ? null : (plazaMemory.get(source) ?? (await readPlaza(source)))
      if (stale) return
      if (cache) {
        plazaMemory.set(source, cache)
        setTagSet(cache.tagSet)
        setPlazaSortId(cache.sortId || sortList[0]?.id || '')
        setTagId(cache.tagId)
        setTagName(cache.tagName)
        setPlazaItems(cache.items)
        setPlazaPage(cache.page)
        setPlazaHasMore(cache.hasMore)
        setPlazaLoading(false)
        return
      }

      const sortId = sortList[0]?.id ?? ''
      setPlazaSortId(sortId)

      let nextTagSet: TagInfo | null = null
      try {
        nextTagSet = await getSonglistTags(source as LX.OnlineSource)
        if (!stale) setTagSet(nextTagSet)
      } catch {
        // 分类失败不阻塞首屏（下游同样静默，只在打开分类弹窗时空白）
      }
      if (stale) return

      // force 必须跟着 skipSnapshot 走：core 的 `getList` 自带按 (平台,排序,分类,页) 的页缓存，
      // 不传 isRefresh 的话「刷新」拿回的仍是同一页——这层缓存不在页面上，光跳过本页快照不够。
      const first = await fetchPlazaPage({
        source,
        sortId,
        tagId: null,
        page: 1,
        force: skipSnapshot,
      })
      if (stale) return
      if (!first) {
        setPlazaFailed(true)
        setPlazaLoading(false)
        return
      }
      setPlazaItems(first.list)
      setPlazaPage(1)
      setPlazaHasMore(first.maxPage > 1)
      setPlazaLoading(false)
      setTagId(null)
      setTagName('')
      const nextCache: PlazaCache = {
        sortId,
        tagId: null,
        tagName: '',
        tagSet: nextTagSet,
        items: first.list,
        page: 1,
        hasMore: first.maxPage > 1,
      }
      plazaMemory.set(source, nextCache)
      void writePlaza(source, nextCache)
    })()

    return () => {
      stale = true
    }
  }, [topTab, source, reloadTick, fetchPlazaPage])

  /* ── 换排序 / 选分类 → 重拉首屏 ── */
  const reloadPlazaWith = useCallback(
    (nextSortId: string, nextTagId: string | null, nextTagName: string) => {
      const targetSource = source
      setPlazaSortId(nextSortId)
      setTagId(nextTagId)
      setTagName(nextTagName)
      setPlazaLoading(true)
      setPlazaFailed(false)
      void (async () => {
        const first = await fetchPlazaPage({
          source: targetSource,
          sortId: nextSortId,
          tagId: nextTagId,
          page: 1,
          force: true,
        })
        if (sourceRef.current !== targetSource) return
        if (!first) {
          setPlazaFailed(true)
          setPlazaLoading(false)
          return
        }
        setPlazaItems(first.list)
        setPlazaPage(1)
        setPlazaHasMore(first.maxPage > 1)
        setPlazaLoading(false)
        const nextCache: PlazaCache = {
          sortId: nextSortId,
          tagId: nextTagId,
          tagName: nextTagName,
          tagSet,
          items: first.list,
          page: 1,
          hasMore: first.maxPage > 1,
        }
        plazaMemory.set(targetSource, nextCache)
        void writePlaza(targetSource, nextCache)
      })()
    },
    [fetchPlazaPage, source, tagSet]
  )

  /* ── 歌单广场续页（滑到底自动拉，下游 `:2292-2300`） ── */
  const plazaMoreBusy = useRef(false)
  const loadMorePlaza = useCallback(() => {
    if (plazaMoreBusy.current || !plazaHasMore || topTab !== 'playlists') return
    plazaMoreBusy.current = true
    const targetSource = source
    const nextPage = plazaPage + 1
    void (async () => {
      const result = await fetchPlazaPage({
        source: targetSource,
        sortId: plazaSortId,
        tagId,
        page: nextPage,
      })
      plazaMoreBusy.current = false
      if (sourceRef.current !== targetSource) return
      if (!result) return
      // 跨页可能重复下发同一条，按 source+id 去重（下游 `:955-959`）；去重后无新增即到底
      const seen = new Set(plazaItems.map((item) => `${item.source}${item.id}`))
      const added = result.list.filter((item) => !seen.has(`${item.source}${item.id}`))
      const next = added.length ? [...plazaItems, ...added] : plazaItems
      const hasMore = added.length > 0 && result.maxPage > nextPage
      setPlazaItems(next)
      setPlazaPage(nextPage)
      setPlazaHasMore(hasMore)
      const cache = plazaMemory.get(targetSource)
      if (cache) {
        const nextCache: PlazaCache = { ...cache, items: next, page: nextPage, hasMore }
        plazaMemory.set(targetSource, nextCache)
        void writePlaza(targetSource, nextCache)
      }
    })()
  }, [fetchPlazaPage, plazaHasMore, plazaItems, plazaPage, plazaSortId, source, tagId, topTab])

  /* ── 下拉刷新：清「已补过封面」记忆 + 强制重拉（下游 `:1666-1673`） ── */
  const refreshStartAt = useRef(0)
  const handleRefresh = useCallback(() => {
    refreshStartAt.current = Date.now()
    setRefreshing(true)
    coverRefreshAttempted.delete(source)
    coversMemory.delete(source)
    plazaMemory.delete(source)
    // 关键：只删内存不够，磁盘快照还在 → 两个 effect 必须收到「跳过快照」的一次性指令
    forceBoardsReload.current = true
    forcePlazaReload.current = true
    setReloadTick((tick) => tick + 1)
  }, [source])

  /*
    收起刷新动画（下游 `:1659-1665` 同形）：400ms 启动窗口 → 等 busy 落定 → 8s 硬超时兜底。
    不用固定延时：固定值在慢网下会「转圈先停、内容后到」，用户以为刷新没反应。
  */
  useEffect(() => {
    if (!refreshing) return
    const timer = setTimeout(() => setRefreshing(false), 8_000)
    return () => clearTimeout(timer)
  }, [refreshing])
  useEffect(() => {
    if (!refreshing) return
    if (boardsLoading || plazaLoading) return
    const wait = Math.max(0, 400 - (Date.now() - refreshStartAt.current))
    const timer = setTimeout(() => setRefreshing(false), wait)
    return () => clearTimeout(timer)
  }, [refreshing, boardsLoading, plazaLoading])

  /* ── 榜首曲封面回填（打开详情时发现封面 → 只更新这一条） ── */
  const handleFirstSongCover = useCallback(
    (detailSource: SourceId, bangid: string, pic: string) => {
      // 写盘一律按榜单**自身来源平台**落键；内存态只在「详情平台 == 当前平台」时才合并
      // （下游 `OnlineBoardsScreen.kt:838-857` 同一个判据：否则会把别平台的封面写进当前平台的快照）
      const existing = coversMemory.get(detailSource) ?? {}
      if (existing[bangid]) return
      const next = { ...existing, [bangid]: pic }
      coversMemory.set(detailSource, next)
      void writeCovers(detailSource, next)
      if (sourceRef.current === detailSource) setCovers(next)
    },
    []
  )

  /* ── 行数据 ── */
  const rows = useMemo<Row[]>(() => {
    if (topTab === 'boards') {
      if (boardsLoading && !boards.length) return [{ key: 'loading', type: 'loading' }]
      if (boardsFailed && !boards.length) {
        return [{ key: 'empty', type: 'empty', text: '榜单加载失败' }]
      }
      const groups = buildBoardGroups(source, boards)
      const result: Row[] = []
      /*
        key 里必须带**组序号**，不能只用组名：静态分组表内组名唯一，但「一个来源下发两个同名分组」
        是真实存在的情况（下游为此专门把 key 写成 `mf_group_${groupIndex}_${group.title}`，
        `OnlineBoardsScreen.kt:2206-2208` 的注释写着「只用 title 当 key 会撞车直接崩」）。
        用序号兜住以后，key 的唯一性由构造保证，不再依赖常量表恰好不重名。
      */
      groups.forEach((group, groupIndex) => {
        result.push({
          key: `section_${groupIndex}_${group.title}`,
          type: 'section',
          title: group.title,
          trailing: `${group.list.length} 个榜单`,
        })
        for (let i = 0; i < group.list.length; i += COLUMNS) {
          result.push({
            key: `boards_${groupIndex}_${i}`,
            type: 'boards',
            cards: group.list.slice(i, i + COLUMNS),
          })
        }
      })
      if (!result.length) return [{ key: 'empty', type: 'empty', text: '暂无榜单' }]
      return result
    }

    // 歌单页签
    if (plazaLoading && !plazaItems.length) return [{ key: 'loading', type: 'loading' }]
    if (plazaFailed && !plazaItems.length) {
      return [{ key: 'empty', type: 'empty', text: '歌单加载失败' }]
    }
    if (!plazaItems.length) return [{ key: 'empty', type: 'empty', text: '暂无歌单' }]
    const result: Row[] = []
    for (let i = 0; i < plazaItems.length; i += COLUMNS) {
      result.push({
        key: `plaza_${i}`,
        type: 'playlists',
        cards: plazaItems.slice(i, i + COLUMNS),
      })
    }
    if (plazaLoading || plazaHasMore) {
      result.push({ key: 'more', type: 'more', busy: plazaLoading })
    }
    return result
  }, [
    boards,
    boardsFailed,
    boardsLoading,
    plazaFailed,
    plazaHasMore,
    plazaItems,
    plazaLoading,
    source,
    topTab,
  ])

  /* ── 渲染 ── */
  const gridCardWidth = useMemo(() => {
    const winWidth = Dimensions.get('window').width
    return (
      (winWidth - scaleSizeW(PAGE.paddingH) * 2 - scaleSizeW(PAGE.rowGap) * (COLUMNS - 1)) / COLUMNS
    )
  }, [])

  const handleOpenBoard = useCallback(
    (board: BoardItem) => {
      setBoardDetail({ source, id: `${source}__${board.bangid}`, name: board.name })
    },
    [source]
  )

  const handleOpenPlaylist = useCallback((item: ListInfoItem) => {
    setPlaylistDetail(item)
  }, [])

  const renderBoardCard = useCallback(
    (board: BoardItem) => (
      <GridCard
        key={board.bangid}
        name={board.name}
        cover={covers[board.bangid] ?? firstSongCoverCache.get(`${source}__${board.bangid}`)}
        width={gridCardWidth}
        onPress={() => handleOpenBoard(board)}
      />
    ),
    [covers, gridCardWidth, handleOpenBoard, source]
  )

  const renderPlaylistCard = useCallback(
    (item: ListInfoItem) => (
      <GridCard
        key={`${item.source}_${item.id}`}
        name={item.name}
        cover={item.img}
        playCount={item.play_count}
        width={gridCardWidth}
        onPress={() => handleOpenPlaylist(item)}
      />
    ),
    [gridCardWidth, handleOpenPlaylist]
  )

  const renderRow: ListRenderItem<Row> = useCallback(
    ({ item }) => {
      switch (item.type) {
        case 'section':
          // 分组标题 + 右侧「N 个榜单」（下游 `OnlineBoardsScreen.kt:2641-2661`：15sp 主色标题、12sp 次级色计数）
          return (
            <SectionHeader title={item.title} trailing={item.trailing} style={styles.section} />
          )
        case 'boards':
          return (
            <View style={styles.gridRow}>
              {item.cards.map(renderBoardCard)}
              {Array.from({ length: COLUMNS - item.cards.length }).map((_, index) => (
                <View key={`gap_${index}`} style={{ width: gridCardWidth }} />
              ))}
            </View>
          )
        case 'playlists':
          return (
            <View style={styles.gridRow}>
              {item.cards.map(renderPlaylistCard)}
              {Array.from({ length: COLUMNS - item.cards.length }).map((_, index) => (
                <View key={`gap_${index}`} style={{ width: gridCardWidth }} />
              ))}
            </View>
          )
        case 'loading':
          return (
            <View style={styles.emptyBox}>
              <Text size={14} color={theme['c-font-label']}>
                {t('loading')}
              </Text>
            </View>
          )
        case 'empty':
          return <EmptyState text={item.text} onRetry={() => setReloadTick((tick) => tick + 1)} />
        case 'more':
          return (
            <TouchableOpacity
              activeOpacity={0.7}
              disabled={item.busy}
              onPress={loadMorePlaza}
              style={styles.moreRow}
            >
              <Text size={13} color={theme['c-primary-font-active']}>
                加载更多
              </Text>
            </TouchableOpacity>
          )
      }
    },
    [gridCardWidth, loadMorePlaza, renderBoardCard, renderPlaylistCard, t, theme]
  )

  /** 分类弹窗的行数据（全部 / 热门标签 / 各分类） */
  const dialogGroups: Array<{ label: string; tags: DialogTag[] }> = useMemo(() => {
    if (!tagSet) return []
    return [
      { label: '全部', tags: [{ id: '', name: '全部' }] },
      ...(tagSet.hotTag?.length
        ? [{ label: '热门标签', tags: tagSet.hotTag as unknown as DialogTag[] }]
        : []),
      ...(tagSet.tags ?? []).map((group) => ({
        label: group.name,
        tags: group.list as unknown as DialogTag[],
      })),
    ]
  }, [tagSet])

  const handlePickTag = useCallback(
    (tag: { id: string; name: string } | null) => {
      setTagDialogVisible(false)
      if (!tag) reloadPlazaWith(plazaSortId, null, '')
      else reloadPlazaWith(plazaSortId, tag.id, tag.name)
    },
    [plazaSortId, reloadPlazaWith]
  )

  // 歌单页签下当前平台若没有 songList 能力 → 落到首个可用平台（下游同款兜底 `:365-374`）
  useEffect(() => {
    if (topTab !== 'playlists') return
    if (plazaSources.some((item) => item.id === source)) return
    const fallback = plazaSources[0]
    if (fallback) setSource(fallback.id)
  }, [source, topTab])

  const platformItems = topTab === 'playlists' ? plazaSources : boardSources

  /* ── 列表头部：Tab + 平台胶囊 +（歌单页签）排序/分类 ── */
  const listHeader = useMemo(
    () => (
      <View style={styles.headerControls}>
        {/* Tab 胶囊 + 平台胶囊并排（下游 `:1696-1741`，跟着列表滚、不吸顶） */}
        <View style={styles.topRow}>
          <View
            style={[styles.pillBar, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}
          >
            {TABS.map((tab) => {
              const selected = tab.id === topTab
              return (
                <TouchableOpacity
                  key={tab.id}
                  activeOpacity={0.75}
                  onPress={() => setTopTab(tab.id)}
                  style={[
                    styles.tabItem,
                    {
                      backgroundColor: selected ? theme['c-content-background'] : 'transparent',
                    },
                  ]}
                >
                  <Text size={13} color={selected ? theme['c-font'] : theme['c-font-label']}>
                    {tab.name}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>

          {/*
            平台条：外壳**只占内容宽**（`flexGrow:0 / flexShrink:1`），内层横滑。
            这处**刻意不用 `HorizontalRow`**，理由写在这里（规矩：改公共件形态要先说明）：
            `HorizontalRow` 的 `getItemLayout` 要求固定 `itemWidth`（`HorizontalRow.tsx:26-28`），
            而下游胶囊是**内容宽**（`WalnutMiuixSurfaces.kt:393`）——用固定宽就是这次被裁的直接原因，
            按最长文案估一个值又会在字号缩放 / 换语言时再次裁或撑出空白。
            下游此处本身也是 `Row + horizontalScroll`（`OnlineBoardsScreen.kt:1718-1722`），不是 LazyRow，
            所以这里用 `ScrollView horizontal` 是与下游同构；单元数 ≤5、且随平台可用性变化，不是长列表。
          */}
          <View
            style={[
              styles.platformShell,
              { backgroundColor: theme['c-primary-light-700-alpha-500'] },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pillRow}
            >
              {platformItems.map((item) => (
                <Pill
                  key={item.id}
                  name={item.name}
                  selected={item.id === source}
                  onPress={() => setSource(item.id as SourceId)}
                />
              ))}
            </ScrollView>
          </View>
        </View>

        {/* 歌单页签：排序（内容宽、可横滑）+ 细竖线 + 分类（紧跟排序）—— 下游 `:2068-2105` */}
        {topTab === 'playlists' ? (
          <View style={styles.sortRow}>
            <View
              style={[
                styles.sortShell,
                { backgroundColor: theme['c-primary-light-700-alpha-500'] },
              ]}
            >
              {sorts.length ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.pillRow}
                >
                  {sorts.map((item) => (
                    <Pill
                      key={item.id}
                      name={item.name}
                      selected={item.id === plazaSortId}
                      onPress={() => reloadPlazaWith(item.id, tagId, tagName)}
                    />
                  ))}
                </ScrollView>
              ) : null}
              {sorts.length ? <View style={styles.sortDivider} /> : null}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => setTagDialogVisible(true)}
                style={[
                  styles.tagChip,
                  {
                    backgroundColor: tagId
                      ? theme['c-content-background']
                      : theme['c-primary-light-700-alpha-500'],
                  },
                ]}
              >
                <Text
                  size={13}
                  numberOfLines={1}
                  color={tagId ? theme['c-font'] : theme['c-font-label']}
                >
                  {tagName || '分类'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </View>
    ),
    [plazaSortId, platformItems, reloadPlazaWith, sorts, source, tagId, tagName, theme, topTab]
  )

  return (
    <>
      <StatusBar />
      <View style={styles.container}>
        {/* 固定顶栏（不随列表滚动）：大标题 24 + 副题 13，下游 `:1552-1585` */}
        <View style={[styles.titleRow, { paddingTop: statusBarHeight + 10 }]}>
          {/* 侧边栏入口：只在有抽屉的壳（样式三）里出现 */}
          <DrawerMenuButton />
          <View style={styles.titleGroup}>
            <Text size={24} color={theme['c-font']}>
              {t('bottom_nav_top')}
            </Text>
            <Text size={13} color={theme['c-font-label']} style={styles.titleSub}>
              {topTab === 'playlists'
                ? `${platformName} · 歌单`
                : `${platformName} · ${t('leaderboard_page_board_count', { num: boards.length })}`}
            </Text>
          </View>
        </View>

        <FlatList
          data={rows}
          renderItem={renderRow}
          keyExtractor={(item) => item.key}
          ListHeaderComponent={listHeader}
          contentContainerStyle={[styles.listContent, { paddingBottom: dockSafeBottom }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={[theme['c-primary-font-active']]}
            />
          }
          onEndReached={topTab === 'playlists' ? loadMorePlaza : undefined}
          onEndReachedThreshold={0.4}
          scrollEventThrottle={16}
          initialNumToRender={6}
          windowSize={5}
          maxToRenderPerBatch={6}
        />
      </View>

      {tagDialogVisible && dialogGroups.length ? (
        <TagDialog
          groups={dialogGroups}
          tagId={tagId}
          onDismiss={() => setTagDialogVisible(false)}
          onPick={handlePickTag}
        />
      ) : null}

      {/* 详情：榜单走既有 MusicList，歌单走既有 SonglistDetail（管理员已定「复用现有、不改造」） */}
      {boardDetail ? (
        <BoardDetailOverlay
          source={boardDetail.source}
          id={boardDetail.id}
          name={boardDetail.name}
          platformName={platformName}
          onBack={() => setBoardDetail(null)}
          onFirstSongCover={handleFirstSongCover}
        />
      ) : null}
      {playlistDetail ? (
        <View style={[StyleSheet.absoluteFill, styles.detailOverlay]}>
          <SonglistDetail
            info={playlistDetail}
            onBack={() => setPlaylistDetail(null)}
            initialScrollToInfo={null}
          />
        </View>
      ) : null}
    </>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: PAGE.paddingH,
    paddingBottom: 10,
  },
  titleGroup: {
    flex: 1,
    minWidth: 0,
  },
  titleSub: {
    marginTop: 2,
  },
  listContent: {
    paddingHorizontal: PAGE.paddingH,
    paddingBottom: 20,
  },
  headerControls: {
    // 头部控件不属于行内容，横向缩进已由 listContent 给，这里不再加
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  pillBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    padding: 3,
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    // 下游 chip 是**全圆角 + 内容内距**（`WalnutMiuixSurfaces.kt:378` 圆角 999、`:393` 水平 14、`:394` 垂直 8、`:406` 字号 13），
    // 不是固定高度的圆角矩形。高度由 13sp 行高 + 2×8 撑出来（≈34），不写死。
    minHeight: 34,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  platformShell: {
    // 只占内容宽、超长才缩（下游 `Modifier.weight(1f, fill = false)`，`OnlineBoardsScreen.kt:1718`）。
    // 原来写 `flex:1` 会强制撑满整行，导致右侧胶囊被 `overflow:hidden` 裁成平口。
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    padding: 3,
    overflow: 'hidden',
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pill: {
    // 内容宽：由文字 + 左右内距撑开（下游 `WalnutMiuixSurfaces.kt:378` 圆角 999、`:393` 内距 14、`:406` 13sp）。
    // **不许改回固定宽**，那是被裁的直接原因（算式见 `Pill` 组件的注释）。
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  sortShell: {
    // 同上：内容宽，让「分类」紧跟排序最后一颗，而不是被推到行尾（下游 `:2068` 是 `fill = false`）
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    padding: 3,
    overflow: 'hidden',
  },
  sortDivider: {
    width: 1,
    height: 14,
    marginHorizontal: 8,
    backgroundColor: 'rgba(128,128,128,0.3)',
  },
  tagChip: {
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    marginRight: 0,
  },
  section: {
    marginTop: 12,
  },
  gridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  cardCover: {
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardName: {
    marginTop: 6,
  },
  playCountBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  emptyRetry: {
    marginTop: 12,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  moreRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  dialogMask: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.35)',
    zIndex: 20,
  },
  dialogCard: {
    maxHeight: '75%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: PAGE.paddingH,
    paddingTop: 16,
    paddingBottom: 24,
  },
  dialogList: {
    marginTop: 12,
  },
  dialogGroup: {
    marginBottom: 6,
  },
  dialogGroupTitle: {
    marginTop: 8,
    marginBottom: 6,
  },
  dialogChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dialogChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  detailOverlay: {
    zIndex: 30,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  detailBackBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailTitleBox: {
    flex: 1,
    minWidth: 0,
    marginLeft: 8,
  },
  detailList: {
    flex: 1,
  },
})
