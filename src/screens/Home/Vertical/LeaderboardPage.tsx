/**
 * 样式四「榜单」页（2026-10-03，仅样式四生效，其它样式仍走原 nav_top 排行榜页）
 *
 * 按用户定义的结构（对齐参考截图）：
 * - 顶部标题区：大标题「榜单」+ 副题「{平台名} · {N} 个榜单」+ 右上角圆形刷新按钮
 * - 大胶囊平台条：企鹅/网易/酷我/酷狗/咪咕 五个平台平铺在胶囊容器里，
 *   选中平台以小胶囊（content-background 圆片）高亮
 * - 精选榜单：热歌榜/新歌榜/飙升榜 三个大卡片（方形封面 + 名称）
 * - 更多榜单：其余榜单以歌单行样式呈现（小封面 + 名称 + 右箭头），右侧标题栏显示「{N} 个榜单」
 * - 点任一榜单 → 本页内铺开该榜单的歌曲列表（复用 Leaderboard/MusicList，与原排行榜页同一数据链路）
 *
 * 固定缓存模式（2026-10-03 用户定稿）：榜单+封面整体持久化（AsyncStorage，仅重装才重置）。
 * 进页面/切平台有缓存直接用、零网络；更新只有两条路——打开详情发现榜首曲封面变了（只更新该条）
 * 与用户手动点刷新。首次安装无缓存才拉一次并落盘。
 *
 * 封面三级：榜单接口封面 → 该榜单第一首歌封面（core 取歌缓存）→ 主题色占位块。
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BackHandler,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import leaderboardState, { type BoardItem } from '@/store/leaderboard/state'
import { getBoardsList, getListDetail } from '@/core/leaderboard'
import musicSdk from '@/utils/musicSdk'
import { createStyle } from '@/utils/tools'
import { getData, saveData } from '@/plugins/storage'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import StatusBar from '@/components/common/StatusBar'
import MusicList, { type MusicListType } from '@/screens/Home/Views/Leaderboard/MusicList'
import { fetchBoardCovers } from './boardCovers'

/** 平台胶囊条目（顺序与措辞按用户 2026-10-03 定义：企鹅、网易、酷我、酷狗、咪咕） */
const SOURCE_ITEMS = [
  { id: 'tx', name: '企鹅' },
  { id: 'wy', name: '网易' },
  { id: 'kw', name: '酷我' },
  { id: 'kg', name: '酷狗' },
  { id: 'mg', name: '咪咕' },
] as const

type SourceId = (typeof SOURCE_ITEMS)[number]['id']

/** 首歌封面缓存（跨平台切换/重进页面持久）：key = `${source}__${bangid}`，空串 = 取过但无封面或失败，避免反复重试 */
const firstSongCoverCache = new Map<string, string>()

/**
 * 固定缓存模式（2026-10-03 用户定稿）：
 * - 榜单 + 两层封面整体持久化（AsyncStorage，仅重装软件才清）；
 * - 进页面/切平台：有缓存直接用，零网络请求；无缓存（首次安装）才拉一次并落盘；
 * - 更新仅两条路：①打开某榜单详情时发现该榜首曲封面变了 → 只更新这一条；
 *   ②用户手动点刷新按钮。其余场景一律不更新、不重拉、不重渲染。
 */
interface BoardPageCache {
  /** 已 normalize 的榜单（酷狗新歌榜补入后的形态） */
  boards: BoardItem[]
  coverMap: Map<string, string>
  songCoverMap: Map<string, string>
}
const cacheKeyPrefix = 'v4__leaderboard__board_cache__'
/** 会话级内存镜像：持有 Map 实例本体，切平台时同引用 setState（React 直接跳过渲染）→ 零中间帧零闪烁 */
const pageCacheMemory = new Map<string, BoardPageCache>()

const readPageCache = async (source: SourceId): Promise<BoardPageCache | null> => {
  const mem = pageCacheMemory.get(source)
  if (mem) return mem
  try {
    const parsed = await getData<{
      boards: BoardItem[]
      covers?: [string, string][]
      songCovers?: [string, string][]
    }>(cacheKeyPrefix + source)
    if (!parsed || !Array.isArray(parsed.boards)) return null
    const cache: BoardPageCache = {
      boards: normalizeBoards(source, parsed.boards),
      coverMap: new Map(parsed.covers ?? []),
      songCoverMap: new Map(parsed.songCovers ?? []),
    }
    pageCacheMemory.set(source, cache)
    return cache
  } catch {
    return null
  }
}

const writePageCache = (
  source: SourceId,
  boards: BoardItem[],
  coverMap: Map<string, string>,
  songCoverMap: Map<string, string>
) => {
  const cache: BoardPageCache = { boards, coverMap, songCoverMap }
  pageCacheMemory.set(source, cache)
  void saveData(cacheKeyPrefix + source, {
    boards,
    covers: [...coverMap.entries()],
    songCovers: [...songCoverMap.entries()],
  }).catch(() => {})
}

/** 为没有榜单封面的榜单拉第一首歌的封面（顺序拉取防并发打爆；复用 core 取歌缓存） */
const buildSongCovers = async (
  source: SourceId,
  boards: BoardItem[],
  coverMap: Map<string, string>
): Promise<Map<string, string>> => {
  const map = new Map<string, string>()
  for (const board of boards) {
    if (coverMap.has(board.bangid)) continue
    const key = `${source}__${board.bangid}`
    if (firstSongCoverCache.has(key)) {
      const cached = firstSongCoverCache.get(key) ?? ''
      if (cached) map.set(board.bangid, cached)
      continue
    }
    firstSongCoverCache.set(key, '')
    try {
      const detail = await getListDetail(key, 1)
      const pic = detail.list[0]?.meta?.picUrl ?? ''
      firstSongCoverCache.set(key, pic)
      if (pic) map.set(board.bangid, pic)
    } catch {
      // 失败保持空串缓存：不反复重试打接口
    }
  }
  return map
}

/** 各平台精选榜单固定口径（按 bangid 顺序）：酷狗按用户 2026-10-03 指定为 TOP500/新歌榜/飙升榜 */
const FEATURED_BANGIDS: Partial<Record<SourceId, string[]>> = {
  kg: ['8888', '74534', '6666'],
}

/** 酷狗静态榜单表缺「新歌榜」（真实接口 rankid 74534，已在浏览器实测存在），在此补入，不动共享 SDK */
const KG_NEW_SONG_BOARD: BoardItem = { id: 'kg__74534', name: '新歌榜', bangid: '74534' }
const normalizeBoards = (source: SourceId, list: BoardItem[]): BoardItem[] =>
  source === 'kg' && !list.some((b) => b.bangid === '74534')
    ? [...list, KG_NEW_SONG_BOARD]
    : list

/** 精选榜单挑选：平台有固定口径先按 bangid 取；否则热歌/新歌/飙升按名称匹配，缺失时用未入选榜单按原顺序补足 3 个 */
const pickFeatured = (source: SourceId, list: BoardItem[]): BoardItem[] => {
  const featured: BoardItem[] = []
  for (const bangid of FEATURED_BANGIDS[source] ?? []) {
    const found = list.find((b) => b.bangid === bangid)
    if (found) featured.push(found)
  }
  for (const rule of ['热歌', '新歌', '飙升']) {
    if (featured.length >= 3) break
    const found = list.find((b) => b.name.includes(rule) && !featured.includes(b))
    if (found) featured.push(found)
  }
  for (const b of list) {
    if (featured.length >= 3) break
    if (!featured.includes(b)) featured.push(b)
  }
  return featured.slice(0, 3)
}

/** 榜单封面：优先真实榜单封面，其次该榜单第一首歌的封面，都没有退主题色占位块 + 榜单名前两字 */
const BoardCover = memo(({ name, size, cover }: { name: string; size: number; cover?: string }) => {
  const theme = useTheme()
  return (
    <View
      style={[
        styles.cover,
        {
          width: size,
          height: size,
          borderRadius: size >= 100 ? 10 : 6,
          backgroundColor: theme['c-primary-light-700-alpha-500'],
        },
      ]}
    >
      {cover ? (
        <Image url={cover} style={{ width: size, height: size }} />
      ) : (
        <Text size={size >= 100 ? 20 : 13} color={theme['c-primary-font-active']}>
          {name.slice(0, 2)}
        </Text>
      )}
    </View>
  )
})

interface BoardDetailInfo {
  source: SourceId
  id: string
  name: string
}

/** 榜单歌曲列表覆盖层：复用原排行榜页的 MusicList（同一数据链路 core/leaderboard） */
const BoardDetail = memo(
  ({
    info,
    onBack,
    onFirstSongCover,
  }: {
    info: BoardDetailInfo
    onBack: () => void
    onFirstSongCover: (source: SourceId, bangid: string, pic: string) => void
  }) => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const listRef = useRef<MusicListType>(null)

  useEffect(() => {
    listRef.current?.loadList(info.source, info.id)
    // 固定缓存模式的「少量更新」口：榜单列表本就在加载（core 有缓存，无额外请求），
    // 顺带读一次榜首曲封面，变了才上报更新这一条，其余场景不碰网络
    void getListDetail(info.id, 1)
      .then((detail) => {
        const pic = detail.list[0]?.meta?.picUrl ?? ''
        const bangid = info.id.split('__')[1] ?? ''
        if (pic && bangid) onFirstSongCover(info.source, bangid, pic)
      })
      .catch(() => {})
    // 本页只在 v4Tab==='top' 时条件挂载（挂载即可见），页内 BackHandler 无跨页串扰风险
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack()
      return true
    })
    return () => sub.remove()
  }, [info, onBack, onFirstSongCover])

  const sourceName = SOURCE_ITEMS.find((s) => s.id === info.source)?.name ?? ''

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-main-background'] }]}>
      <View style={[styles.detailHeader, { paddingTop: statusBarHeight + 6 }]}>
        <TouchableOpacity
          style={styles.detailBackBtn}
          activeOpacity={0.7}
          onPress={onBack}
        >
          <Icon name="chevron-left" size={20} color={theme['c-font']} />
        </TouchableOpacity>
        <View style={styles.detailTitleBox}>
          <Text size={16} numberOfLines={1} color={theme['c-font']}>
            {info.name}
          </Text>
          <Text size={11} color={theme['c-font-label']}>
            {sourceName} · {t('bottom_nav_top')}
          </Text>
        </View>
      </View>
      <View style={styles.detailList}>
        <MusicList ref={listRef} />
      </View>
    </View>
  )
})

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const [source, setSource] = useState<SourceId>('tx')
  // 初始 state 同步取会话内存缓存：重进榜单页首帧就是完整内容，不再闪空帧
  const initialCache = pageCacheMemory.get('tx')
  const [boards, setBoards] = useState<BoardItem[]>(() => initialCache?.boards ?? [])
  // 当前平台 bangid -> 封面 URL（原始接口增量拉取，拉不到用占位块）
  const [coverMap, setCoverMap] = useState<Map<string, string>>(
    () => initialCache?.coverMap ?? new Map()
  )
  // 原始接口没给封面的榜单：用该榜单第一首歌的封面兜底（bangid -> url）
  const [songCoverMap, setSongCoverMap] = useState<Map<string, string>>(
    () => initialCache?.songCoverMap ?? new Map()
  )
  const [refreshing, setRefreshing] = useState(false)
  const [detail, setDetail] = useState<BoardDetailInfo | null>(null)
  // 当前 state 三件套归属的平台：防止切平台瞬间把旧平台数据写进新平台缓存键（竞态守卫）
  const [loadedSource, setLoadedSource] = useState<SourceId | null>(initialCache ? 'tx' : null)

  // 平台清单按运行时可用源过滤（与原排行榜页同口径：有 getBoards 的源才展示）
  const availableSources = useMemo(
    () => SOURCE_ITEMS.filter((s) => leaderboardState.sources.includes(s.id)),
    []
  )

  /** 切平台：会话内存命中的平台直接同步原子切换（同帧换齐榜单+两层封面，无中间错配帧） */
  const selectSource = useCallback((nextSource: SourceId) => {
    setSource(nextSource)
    const cached = pageCacheMemory.get(nextSource)
    if (cached) {
      setLoadedSource(nextSource)
      setBoards(cached.boards)
      setCoverMap(cached.coverMap)
      setSongCoverMap(cached.songCoverMap)
    }
  }, [])

  useEffect(() => {
    // selectSource 已同步完成切换（或本 effect 已完成加载），不再重复走异步
    if (loadedSource === source) return
    let stale = false
    void (async () => {
      // 固定缓存模式：有缓存直接用（storage 只在会话首读一次），无缓存才拉一次
      const cached = await readPageCache(source)
      if (stale) return
      if (cached) {
        // 同步连发三连 set，React 18 自动批处理 → 单帧原子换齐，无「新榜单配旧封面」错配帧
        setLoadedSource(source)
        setBoards(cached.boards)
        setCoverMap(cached.coverMap)
        setSongCoverMap(cached.songCoverMap)
        return
      }
      const list = normalizeBoards(source, await getBoardsList(source))
      if (stale) return
      setBoards(list)
      const covers = await fetchBoardCovers(source)
      if (stale) return
      setCoverMap(covers)
      const songCovers = await buildSongCovers(source, list, covers)
      if (stale) return
      setSongCoverMap(songCovers)
      setLoadedSource(source)
      writePageCache(source, list, covers, songCovers)
    })()
    return () => {
      stale = true
    }
  }, [source, loadedSource])

  // 缓存任一部分变化后整体落盘（持久化：仅重装软件才重置）
  useEffect(() => {
    if (!boards.length || loadedSource !== source) return
    writePageCache(source, boards, coverMap, songCoverMap)
  }, [source, boards, coverMap, songCoverMap, loadedSource])

  // 「少量更新」口：打开榜单详情发现榜首曲封面变了 → 只更新该榜单这一条
  const handleFirstSongCover = useCallback(
    (detailSource: SourceId, bangid: string, pic: string) => {
      if (detailSource !== source) return
      setSongCoverMap((prev) => {
        if (prev.get(bangid) === pic) return prev
        return new Map(prev).set(bangid, pic)
      })
    },
    [source]
  )

  const handleRefresh = useCallback(() => {
    if (loadedSource !== source) return
    setRefreshing(true)
    void (async () => {
      try {
        const board = await musicSdk[source]?.leaderboard.getBoards()
        if (board) setBoards(normalizeBoards(source, board.list))
        const covers = await fetchBoardCovers(source)
        setCoverMap(covers)
        const list = normalizeBoards(source, board?.list ?? boards)
        const songCovers = await buildSongCovers(source, list, covers)
        setSongCoverMap(songCovers)
      } catch {
        // 刷新失败保留现有缓存内容
      } finally {
        setRefreshing(false)
      }
    })()
  }, [source, boards, loadedSource])

  const closeDetail = useCallback(() => setDetail(null), [])

  const { featured, more } = useMemo(() => {
    const featuredList = pickFeatured(source, boards)
    const featuredIds = new Set(featuredList.map((b) => b.id))
    return { featured: featuredList, more: boards.filter((b) => !featuredIds.has(b.id)) }
  }, [source, boards])

  const sourceName = availableSources.find((s) => s.id === source)?.name ?? ''

  return (
    <>
      {/* 状态栏透明化由本页自持：v4Tab==='top' 时不渲染 Header，不补会回黑条（同「我的」页） */}
      <StatusBar />
      <ScrollView
        style={{ ...styles.container, paddingTop: statusBarHeight }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* 标题区：大标题 + 副题 + 圆形刷新按钮 */}
        <View style={styles.header}>
          <View style={styles.headerMeta}>
            <Text size={22} color={theme['c-font']}>
              {t('bottom_nav_top')}
            </Text>
            <Text size={12} color={theme['c-font-label']} style={styles.headerSub}>
              {sourceName} · {t('leaderboard_page_board_count', { num: boards.length })}
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.refreshBtn,
              { borderColor: theme['c-border-background'] },
            ]}
            activeOpacity={0.7}
            onPress={handleRefresh}
          >
            <Icon
              name="single-loop"
              size={18}
              color={refreshing ? theme['c-primary-font-active'] : theme['c-font-label']}
            />
          </TouchableOpacity>
        </View>

        {/* 大胶囊平台条：选中平台为小胶囊高亮 */}
        <View
          style={[
            styles.sourcePill,
            { backgroundColor: theme['c-primary-light-700-alpha-500'] },
          ]}
        >
          {availableSources.map((s) => {
            const selected = s.id === source
            return (
              <TouchableOpacity
                key={s.id}
                style={styles.sourceItem}
                activeOpacity={0.75}
                onPress={() => selectSource(s.id)}
              >
                <View
                  style={[
                    styles.sourcePillItem,
                    selected
                      ? { backgroundColor: theme['c-content-background'] }
                      : styles.sourcePillItemTransparent,
                  ]}
                >
                  <Text
                    size={13}
                    numberOfLines={1}
                    color={selected ? theme['c-font'] : theme['c-font-label']}
                  >
                    {s.name}
                  </Text>
                </View>
              </TouchableOpacity>
            )
          })}
        </View>

        {/* 精选榜单：热歌/新歌/飙升 三个大卡片 */}
        {featured.length ? (
          <>
            <Text size={15} style={styles.sectionTitle} color={theme['c-font']}>
              {t('leaderboard_page_featured')}
            </Text>
            <View style={styles.featuredRow}>
              {featured.map((board) => (
                <TouchableOpacity
                  key={board.id}
                  style={styles.featuredCard}
                  activeOpacity={0.78}
                  onPress={() => setDetail({ source, id: board.id, name: board.name })}
                >
                  <BoardCover
                    name={board.name}
                    size={104}
                    cover={coverMap.get(board.bangid) ?? songCoverMap.get(board.bangid)}
                  />
                  <Text
                    size={13}
                    numberOfLines={1}
                    color={theme['c-font']}
                    style={styles.featuredName}
                  >
                    {board.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : null}

        {/* 更多榜单：歌单行样式（小封面 + 名称 + 右箭头） */}
        {more.length ? (
          <>
            <View style={styles.moreHeader}>
              <Text size={15} color={theme['c-font']}>
                {t('leaderboard_page_more')}
              </Text>
              <Text size={12} color={theme['c-font-label']}>
                {t('leaderboard_page_board_count', { num: more.length })}
              </Text>
            </View>
            {more.map((board) => (
              <TouchableOpacity
                key={board.id}
                style={styles.moreRow}
                activeOpacity={0.78}
                onPress={() => setDetail({ source, id: board.id, name: board.name })}
              >
                <BoardCover
                  name={board.name}
                  size={48}
                  cover={coverMap.get(board.bangid) ?? songCoverMap.get(board.bangid)}
                />
                <Text
                  size={14}
                  numberOfLines={1}
                  color={theme['c-font']}
                  style={styles.moreName}
                >
                  {board.name}
                </Text>
                <Icon name="chevron-right" size={14} color={theme['c-font-label']} />
              </TouchableOpacity>
            ))}
          </>
        ) : null}
      </ScrollView>
      {/* 榜单歌曲列表覆盖层（点任一榜单后本页内铺开，返回收起） */}
      {detail ? (
        <BoardDetail info={detail} onBack={closeDetail} onFirstSongCover={handleFirstSongCover} />
      ) : null}
    </>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
  },
  headerMeta: {
    flex: 1,
    minWidth: 0,
  },
  headerSub: {
    marginTop: 4,
  },
  refreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourcePill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    marginTop: 14,
    padding: 3,
  },
  sourceItem: {
    flex: 1,
  },
  sourcePillItem: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 32,
    borderRadius: 17,
    paddingHorizontal: 4,
  },
  sourcePillItemTransparent: {
    backgroundColor: 'transparent',
  },
  sectionTitle: {
    fontWeight: '700',
    marginTop: 18,
    marginBottom: 12,
  },
  featuredRow: {
    flexDirection: 'row',
    gap: 12,
  },
  featuredCard: {
    width: 104,
  },
  featuredName: {
    marginTop: 8,
  },
  cover: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  moreHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 6,
  },
  moreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  moreName: {
    flex: 1,
    minWidth: 0,
    marginLeft: 12,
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
