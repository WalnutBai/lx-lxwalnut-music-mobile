import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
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
import { useSurface, useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { isOnlinePlatformVisible } from '@/core/onlineVisibility'
import leaderboardState, { type BoardItem } from '@/store/leaderboard/state'
import musicSdk from '@/utils/musicSdk'
import { getBoardsList, getListDetail } from '@/core/leaderboard'
import { getList as getSonglistPage, getTags as getSonglistTags } from '@/core/songlist'
import type { ListInfo, ListInfoItem, TagInfo } from '@/store/songlist/state'
import { getData, saveData } from '@/plugins/storage'
import { createStyle } from '@/utils/tools'
import { getLayoutScale } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'

import { Icon } from '@/components/common/Icon'
import StatusBar from '@/components/common/StatusBar'
import SectionHeader from '@/components/section/SectionHeader'
import PageTopBar from './PageTopBar'

import GridCard from './PlaylistGridCard'

import { CARD, PAGE } from '@/theme/sectionMetrics'
import BoardDetail from '@/screens/Home/Views/Leaderboard/BoardDetail'
import SlideInFromRight from '@/components/common/SlideInFromRight'
import SonglistDetail from '@/screens/SonglistDetail'
import OpenListModal, {
  type ModalType as OpenListModalType,
} from '@/screens/Home/Views/SongList/HeaderBar/OpenList/Modal'
import { storageDataPrefix } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { fetchBoardCovers } from './boardCovers'
import { buildBoardGroups } from './leaderboardGroups'
import { getActiveNavId, registerListLocator } from '@/core/listLocator'

/** Keys of online playlists / boards look like `<source>__<id>`. */
const ONLINE_KEY_SOURCES = ['wy', 'tx', 'kg', 'kw', 'mg', 'bilibili']

const TABS = [
  { id: 'boards', name: '榜单' },
  { id: 'playlists', name: '歌单' },
] as const
type TabId = (typeof TABS)[number]['id']

const BOARD_SOURCES = [
  { id: 'tx', name: '企鹅' },
  { id: 'wy', name: '网易' },
  { id: 'kg', name: '酷狗' },
  { id: 'kw', name: '酷我' },
  { id: 'mg', name: '咪咕' },
] as const
type SourceId = (typeof BOARD_SOURCES)[number]['id']

const BOARD_COVERS_KEY = storageDataPrefix.boardCovers
const PLAZA_STATE_KEY = storageDataPrefix.plazaState

const MIN_COLUMNS = 3

const coversMemory = new Map<string, Record<string, string>>()
/** Boards per platform, so locating can reopen a chart even when another tab is active. */
const boardsMemory = new Map<string, BoardItem[]>()
const plazaMemory = new Map<string, PlazaCache>()
const coverRefreshAttempted = new Set<string>()
const firstSongCoverCache = new Map<string, string>()

const AUTO_FIRST_COVER_LIMIT = 4

const firstSongCoverAttempted = new Set<string>()

const firstSongCoverUsed = new Map<string, number>()

const resolveBoardSources = () => {
  const available = BOARD_SOURCES.filter((s) =>
    leaderboardState.sources.includes(s.id as LX.OnlineSource)
  )
  const all = available.length ? available : [...BOARD_SOURCES]
  const boards = all.filter((item) => isOnlinePlatformVisible(item.id, 'leaderboard'))
  const plaza = boards.filter((s) => {
    const sdk = (musicSdk as any)[s.id]
    return typeof sdk?.songList?.getList === 'function'
  })
  return { boardSources: boards, plazaSources: plaza }
}

const sortsOf = (source: SourceId): Array<{ id: string; name: string }> => {
  const sdk = (musicSdk as any)[source]
  const list = sdk?.songList?.sortList
  if (!Array.isArray(list)) return []
  return list.map((item: any) => ({ id: String(item.id), name: String(item.name) }))
}

/** Every songList.getList implementation returns only {list,total,page,limit,source}; ListInfo.maxPage exists in the type only, so derive it. */
const maxPageOf = (info: Pick<ListInfo, 'total' | 'limit'> & { maxPage?: number }): number => {
  if (typeof info.maxPage === 'number' && info.maxPage > 0) return info.maxPage
  const total = Number(info.total)
  const limit = Number(info.limit)
  if (!Number.isFinite(limit) || limit <= 0) return 1
  if (!Number.isFinite(total) || total <= 0) return 1
  return Math.max(1, Math.ceil(total / limit))
}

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
  } catch {}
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
  } catch {}
}

type Row =
  | { key: string; type: 'section'; title: string; trailing: string }
  | { key: string; type: 'boards'; cards: BoardItem[] }
  | { key: string; type: 'playlists'; cards: ListInfoItem[] }
  | { key: string; type: 'empty'; text: string }
  | { key: string; type: 'loading' }
  | { key: string; type: 'more'; busy: boolean }

const Pill = memo(
  ({ name, selected, onPress }: { name: string; selected: boolean; onPress: () => void }) => {
    const theme = useTheme()
    const surface = useSurface()
    return (
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={onPress}
        style={[styles.pill, { backgroundColor: selected ? surface.elevated : 'transparent' }]}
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
    const surface = useSurface()
    const body = (
      <>
        <Text size={16} color={theme['c-font']}>
          全部分类
        </Text>
        <FlatList
          data={groups}
          keyExtractor={(item) => item.label}
          style={styles.dialogList}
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
                          backgroundColor: selected ? surface.elevated : surface.surface,
                          borderColor: selected ? 'transparent' : surface.border,
                          borderWidth: StyleSheet.hairlineWidth,
                        },
                      ]}
                    >
                      <Text
                        size={13}
                        color={selected ? theme['c-primary-font-active'] : theme['c-font-label']}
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
      </>
    )
    return (
      <Modal visible transparent animationType="fade" onRequestClose={onDismiss}>
        <View style={styles.dialogMask}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onDismiss} />
          {}
          <View style={[styles.dialogCard, { backgroundColor: theme['c-backdrop'] }]}>
            <View style={styles.dialogHandle} />
            {body}
          </View>
        </View>
      </Modal>
    )
  }
)

interface LeaderboardPageProps {
  requestedTab?: TabId
  onRequestedTabHandled?: () => void
  fixedTab?: TabId
}

export default memo(
  ({ requestedTab, onRequestedTabHandled, fixedTab }: LeaderboardPageProps = {}) => {
    const theme = useTheme()
    const surface = useSurface()
    const t = useI18n()
    const statusBarHeight = useStatusbarHeight()
    const dockSafeBottom = useBottomPlayerSafePadding()

    const onlineVisibility = useSettingValue('online.platformVisibility')
    const { boardSources, plazaSources } = useMemo(() => resolveBoardSources(), [onlineVisibility])

    const [topTab, setTopTab] = useState<TabId>(fixedTab ?? 'boards')
    const [source, setSource] = useState<SourceId>(() => boardSources[0]?.id ?? BOARD_SOURCES[0].id)
    const [reloadTick, setReloadTick] = useState(0)

    const [boards, setBoards] = useState<BoardItem[]>([])
    const [covers, setCovers] = useState<Record<string, string>>({})
    const [boardsFailed, setBoardsFailed] = useState(false)
    const [boardsLoading, setBoardsLoading] = useState(true)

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
    const [plazaOwnerSource, setPlazaOwnerSource] = useState<SourceId | null>(null)
    const plazaReqSeq = useRef(0)
    const refreshKeepRef = useRef<{
      source: SourceId | null
      sortId: string
      tagId: string | null
      tagName: string
      tagSet: TagInfo | null
    }>({
      source: null,
      sortId: '',
      tagId: null,
      tagName: '',
      tagSet: null,
    })
    const [tagDialogVisible, setTagDialogVisible] = useState(false)
    const [refreshing, setRefreshing] = useState(false)

    const [boardDetail, setBoardDetail] = useState<{
      source: SourceId
      id: string
      name: string
    } | null>(null)
    const [playlistDetail, setPlaylistDetail] = useState<ListInfoItem | null>(null)
    /** Set when the detail was opened by long-press locating (auto scroll target). */
    const [boardScrollInfo, setBoardScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)
    const [playlistScrollInfo, setPlaylistScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(
      null
    )
    const openListModalRef = useRef<OpenListModalType>(null)

    const [containerWidth, setContainerWidth] = useState(0)
    const availableWidth = useMemo(() => {
      const width = containerWidth || Dimensions.get('window').width
      return Math.max(0, width - getLayoutScale(PAGE.paddingH) * 2)
    }, [containerWidth])
    const columns = useMemo(() => {
      const gap = getLayoutScale(PAGE.rowGap)
      const target = getLayoutScale(CARD.square)
      if (availableWidth <= 0 || target <= 0) return MIN_COLUMNS
      return Math.max(MIN_COLUMNS, Math.floor((availableWidth + gap) / (target + gap)))
    }, [availableWidth])

    useEffect(() => {
      if (!requestedTab) return
      if (fixedTab) return
      setBoardDetail(null)
      setPlaylistDetail(null)
      setTopTab(requestedTab)
      onRequestedTabHandled?.()
    }, [requestedTab, onRequestedTabHandled])

    const sourceRef = useRef(source)
    useEffect(() => {
      sourceRef.current = source
    }, [source])

    const platformName = useMemo(
      () => boardSources.find((item) => item.id === source)?.name ?? '',
      [source]
    )

    const forceBoardsReload = useRef(false)
    const forcePlazaReload = useRef(false)

    useEffect(() => {
      if (!boardSources.some((item) => item.id === source)) {
        setBoardsLoading(false)
        return
      }
      let stale = false
      setBoardsLoading(true)
      setBoardsFailed(false)

      const memoryCovers = coversMemory.get(source)
      if (memoryCovers) setCovers(memoryCovers)

      void (async () => {
        const skipSnapshot = forceBoardsReload.current
        forceBoardsReload.current = false

        let list: BoardItem[] = []
        try {
          if (skipSnapshot) {
            const board = await ((musicSdk as any)[source]?.leaderboard?.getBoards() as Promise<{
              list: BoardItem[]
            }>)
            if (!board?.list?.length) throw new Error('boards empty')
            list = board.list
          } else {
            list = await getBoardsList(source as LX.OnlineSource)
          }
          if (stale) return
          boardsMemory.set(source, list)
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

        let coverMap: Record<string, string> | null = null
        if (!skipSnapshot) {
          coverMap = coversMemory.get(source) ?? (await readCovers(source)) ?? null
          if (stale) return
          if (coverMap) coversMemory.set(source, coverMap)
        }
        if (!coverMap && (skipSnapshot || !coverRefreshAttempted.has(source))) {
          const fetched = await fetchBoardCovers(source)
          if (stale) return
          if (fetched.size) {
            const record: Record<string, string> = {}
            fetched.forEach((url, id) => {
              record[id] = url
            })
            coverRefreshAttempted.add(source)
            coversMemory.set(source, record)
            coverMap = record
          }
        }
        if (coverMap) setCovers(coverMap)

        const missing = list.filter(
          (board) =>
            !coverMap?.[board.bangid] && !firstSongCoverCache.has(`${source}__${board.bangid}`)
        )
        const used = firstSongCoverUsed.get(source) ?? 0
        const budget = Math.max(0, AUTO_FIRST_COVER_LIMIT - used)
        if (missing.length && budget > 0) {
          const targets = missing.slice(0, budget)

          firstSongCoverUsed.set(source, used + targets.length)
          const repaired: Record<string, string> = {}
          for (const board of targets) {
            const cacheKey = `${source}__${board.bangid}`
            if (firstSongCoverAttempted.has(cacheKey)) continue
            firstSongCoverAttempted.add(cacheKey)
            try {
              const detail = await getListDetail(cacheKey, 1)
              if (stale) return
              const pic = detail.list[0]?.meta?.picUrl ?? ''
              if (!pic) continue
              firstSongCoverCache.set(cacheKey, pic)
              repaired[board.bangid] = pic
            } catch {}
          }
          if (Object.keys(repaired).length) {
            const merged = { ...(coversMemory.get(source) ?? coverMap ?? {}), ...repaired }
            coversMemory.set(source, merged)
            if (sourceRef.current === source) setCovers(merged)
            void writeCovers(source, merged)
          }
        }
      })()

      return () => {
        stale = true
      }
    }, [source, reloadTick, boardSources])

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
          if (sourceRef.current !== opts.source) return null
          return result
        } catch (err: any) {
          if (sourceRef.current === opts.source) {
            console.log(
              `[LIST][square] load_failed platform=${opts.source} sort=${opts.sortId} tag=${opts.tagId ?? ''} page=${opts.page} reason=${err?.message}`
            )
          }
          return null
        }
      },
      []
    )

    useEffect(() => {
      if (topTab !== 'playlists') {
        forcePlazaReload.current = false
        return
      }
      if (!plazaSources.some((item) => item.id === source)) {
        setPlazaLoading(false)
        return
      }
      let stale = false
      const seq = ++plazaReqSeq.current
      setPlazaLoading(true)
      setPlazaFailed(false)

      void (async () => {
        const sortList = sortsOf(source)
        if (stale) return
        setSorts(sortList)

        const skipSnapshot = forcePlazaReload.current
        forcePlazaReload.current = false
        const cache = skipSnapshot ? null : (plazaMemory.get(source) ?? (await readPlaza(source)))
        if (stale || seq !== plazaReqSeq.current) return
        if (cache) {
          plazaMemory.set(source, cache)
          setTagSet(cache.tagSet)
          setPlazaSortId(cache.sortId || sortList[0]?.id || '')
          setTagId(cache.tagId)
          setTagName(cache.tagName)
          setPlazaItems(cache.items)
          setPlazaPage(cache.page)
          setPlazaHasMore(cache.hasMore)
          setPlazaOwnerSource(source)
          setPlazaLoading(false)
          if (!cache.tagSet) {
            void getSonglistTags(source as LX.OnlineSource)
              .then((info) => {
                if (stale) return
                setTagSet(info)
                const current = plazaMemory.get(source)
                if (!current) return
                const nextCache: PlazaCache = { ...current, tagSet: info }
                plazaMemory.set(source, nextCache)
                void writePlaza(source, nextCache)
              })
              .catch(() => {})
          }
          return
        }

        const keep =
          skipSnapshot && refreshKeepRef.current.source === source ? refreshKeepRef.current : null
        const sortId = keep?.sortId || sortList[0]?.id || ''
        setPlazaSortId(sortId)

        let nextTagSet: TagInfo | null = null
        try {
          nextTagSet = await getSonglistTags(source as LX.OnlineSource)
          if (!stale) setTagSet(nextTagSet)
        } catch {}
        if (stale || seq !== plazaReqSeq.current) return

        const first = await fetchPlazaPage({
          source,
          sortId,
          tagId: keep?.tagId ?? null,
          page: 1,
          force: skipSnapshot,
        })
        if (stale || seq !== plazaReqSeq.current) return
        if (!first) {
          setPlazaFailed(true)
          setPlazaLoading(false)
          return
        }
        setPlazaItems(first.list)
        setPlazaPage(1)
        setPlazaHasMore(maxPageOf(first) > 1)
        setPlazaOwnerSource(source)
        setPlazaLoading(false)
        setTagId(keep?.tagId ?? null)
        setTagName(keep?.tagName ?? '')
        const nextCache: PlazaCache = {
          sortId,
          tagId: keep?.tagId ?? null,
          tagName: keep?.tagName ?? '',
          tagSet: nextTagSet ?? keep?.tagSet ?? plazaMemory.get(source)?.tagSet ?? null,
          items: first.list,
          page: 1,
          hasMore: maxPageOf(first) > 1,
        }
        plazaMemory.set(source, nextCache)
        void writePlaza(source, nextCache)
      })()

      return () => {
        stale = true
      }
    }, [topTab, source, reloadTick, fetchPlazaPage, plazaSources])

    const reloadPlazaWith = useCallback(
      (nextSortId: string, nextTagId: string | null, nextTagName: string) => {
        const targetSource = source
        const seq = ++plazaReqSeq.current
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
          if (sourceRef.current !== targetSource || seq !== plazaReqSeq.current) return
          if (!first) {
            setPlazaFailed(true)
            setPlazaLoading(false)
            return
          }
          setPlazaItems(first.list)
          setPlazaPage(1)
          setPlazaHasMore(maxPageOf(first) > 1)
          setPlazaOwnerSource(targetSource)
          setPlazaLoading(false)
          const nextCache: PlazaCache = {
            sortId: nextSortId,
            tagId: nextTagId,
            tagName: nextTagName,
            tagSet: tagSet ?? plazaMemory.get(targetSource)?.tagSet ?? null,
            items: first.list,
            page: 1,
            hasMore: maxPageOf(first) > 1,
          }
          plazaMemory.set(targetSource, nextCache)
          void writePlaza(targetSource, nextCache)
        })()
      },
      [fetchPlazaPage, source, tagSet]
    )

    const plazaMoreBusy = useRef(false)
    const loadMorePlaza = useCallback(() => {
      if (plazaMoreBusy.current || !plazaHasMore || topTab !== 'playlists') return
      if (plazaOwnerSource !== source) return
      plazaMoreBusy.current = true
      const targetSource = source
      const seq = plazaReqSeq.current
      const nextPage = plazaPage + 1
      void (async () => {
        const result = await fetchPlazaPage({
          source: targetSource,
          sortId: plazaSortId,
          tagId,
          page: nextPage,
        })
        plazaMoreBusy.current = false
        if (sourceRef.current !== targetSource || seq !== plazaReqSeq.current) return
        if (!result) return
        const seen = new Set(plazaItems.map((item) => `${item.source}${item.id}`))
        const added = result.list.filter((item) => !seen.has(`${item.source}${item.id}`))
        const next = added.length ? [...plazaItems, ...added] : plazaItems
        const hasMore = added.length > 0 && maxPageOf(result) > nextPage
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
    }, [
      fetchPlazaPage,
      plazaHasMore,
      plazaItems,
      plazaOwnerSource,
      plazaPage,
      plazaSortId,
      source,
      tagId,
      topTab,
    ])

    const refreshStartAt = useRef(0)
    const handleRefresh = useCallback(() => {
      if (!(topTab === 'playlists' ? plazaSources : boardSources).length) return
      refreshKeepRef.current = { source, sortId: plazaSortId, tagId, tagName, tagSet }
      refreshStartAt.current = Date.now()
      setRefreshing(true)
      coverRefreshAttempted.delete(source)
      coversMemory.delete(source)

      firstSongCoverUsed.delete(source)
      for (const key of [...firstSongCoverAttempted]) {
        if (key.startsWith(`${source}__`)) firstSongCoverAttempted.delete(key)
      }
      plazaMemory.delete(source)
      forceBoardsReload.current = true
      forcePlazaReload.current = true
      setReloadTick((tick) => tick + 1)
    }, [boardSources, plazaSources, plazaSortId, source, tagId, tagName, tagSet, topTab])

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

    const handleFirstSongCover = useCallback(
      (detailSource: SourceId, bangid: string, pic: string) => {
        const existing = coversMemory.get(detailSource) ?? {}
        if (existing[bangid]) return
        const next = { ...existing, [bangid]: pic }
        coversMemory.set(detailSource, next)
        void writeCovers(detailSource, next)
        if (sourceRef.current === detailSource) setCovers(next)
      },
      []
    )

    const rows = useMemo<Row[]>(() => {
      if (topTab === 'boards' && !boardSources.length) {
        return [{ key: 'empty', type: 'empty', text: '榜单已在设置里全部隐藏' }]
      }
      if (topTab === 'playlists' && !plazaSources.length) {
        return [{ key: 'empty', type: 'empty', text: '歌单已在设置里全部隐藏' }]
      }
      if (topTab === 'boards') {
        if (boardsLoading && !boards.length) return [{ key: 'loading', type: 'loading' }]
        if (boardsFailed && !boards.length) {
          return [{ key: 'empty', type: 'empty', text: '榜单加载失败' }]
        }
        const groups = buildBoardGroups(source, boards)
        const result: Row[] = []
        groups.forEach((group, groupIndex) => {
          result.push({
            key: `section_${groupIndex}_${group.title}`,
            type: 'section',
            title: group.title,
            trailing: `${group.list.length} 个榜单`,
          })
          for (let i = 0; i < group.list.length; i += columns) {
            result.push({
              key: `boards_${groupIndex}_${i}`,
              type: 'boards',
              cards: group.list.slice(i, i + columns),
            })
          }
        })
        if (!result.length) return [{ key: 'empty', type: 'empty', text: '暂无榜单' }]
        return result
      }

      const plazaOwned = plazaOwnerSource === source
      if (!plazaOwned) {
        if (plazaFailed) return [{ key: 'empty', type: 'empty', text: '歌单加载失败' }]
        return [{ key: 'loading', type: 'loading' }]
      }
      if (plazaLoading && !plazaItems.length) return [{ key: 'loading', type: 'loading' }]
      if (plazaFailed && !plazaItems.length) {
        return [{ key: 'empty', type: 'empty', text: '歌单加载失败' }]
      }
      if (!plazaItems.length) return [{ key: 'empty', type: 'empty', text: '暂无歌单' }]
      const result: Row[] = []
      for (let i = 0; i < plazaItems.length; i += columns) {
        result.push({
          key: `plaza_${i}`,
          type: 'playlists',
          cards: plazaItems.slice(i, i + columns),
        })
      }
      if (plazaLoading || plazaHasMore) {
        result.push({ key: 'more', type: 'more', busy: plazaLoading })
      }
      return result
    }, [
      boardSources,
      boards,
      boardsFailed,
      boardsLoading,
      columns,
      plazaFailed,
      plazaHasMore,
      plazaItems,
      plazaLoading,
      plazaOwnerSource,
      plazaSources,
      source,
      topTab,
    ])

    const gridCardWidth = useMemo(() => {
      const gap = getLayoutScale(PAGE.rowGap)
      const width = (availableWidth - gap * (columns - 1)) / columns
      return width > 0 ? width : getLayoutScale(CARD.square)
    }, [availableWidth, columns])

    const handleOpenBoard = useCallback(
      (
        board: BoardItem,
        scrollInfo: LX.Music.MusicInfoOnline | null = null,
        boardSource: SourceId = source
      ) => {
        setBoardScrollInfo(scrollInfo)
        setBoardDetail({
          source: boardSource,
          id: `${boardSource}__${board.bangid}`,
          name: board.name,
        })
      },
      [source]
    )

    const handleOpenPlaylist = useCallback(
      (item: ListInfoItem, scrollInfo: LX.Music.MusicInfoOnline | null = null) => {
        setPlaylistScrollInfo(scrollInfo)
        setPlaylistDetail(item)
      },
      []
    )

    /*
      Locating from this page: boards and playlist details live here as inline panels,
      so this page owns their keys. Without it, locating a song played from a chart had
      to push a screen from outside (which bounced back and took the app down with it).
    */
    useEffect(() => {
      const isActive = () => {
        const nav = getActiveNavId()
        return nav === 'nav_top' || nav === 'nav_plaza_songlist'
      }
      const navId = () => (isActive() ? getActiveNavId() : 'nav_top')
      return registerListLocator(
        (listId) => ONLINE_KEY_SOURCES.some((item) => listId.startsWith(`${item}__`)),
        {
          navId,
          isActive,
          activate: (musicInfo, listId) => {
            const splitAt = listId.indexOf('__')
            const boardSource = listId.slice(0, splitAt) as SourceId
            const id = listId.slice(splitAt + 2)
            if (!id) return false
            const sourceBoards =
              boardSource === source ? boards : (boardsMemory.get(boardSource) ?? [])
            const board = sourceBoards.find((item) => String(item.bangid) === id)
            if (board) {
              handleOpenBoard(board, musicInfo as LX.Music.MusicInfoOnline, boardSource)
              return true
            }
            const openFallback = () => {
              handleOpenPlaylist(
                {
                  id,
                  source: boardSource as LX.OnlineSource,
                  name: '',
                  author: '',
                  img: undefined,
                  desc: undefined,
                },
                musicInfo as LX.Music.MusicInfoOnline
              )
            }
            void getBoardsList(boardSource as LX.OnlineSource)
              .then((list) => {
                boardsMemory.set(boardSource, list)
                const found = list.find((item) => String(item.bangid) === id)
                if (found) {
                  handleOpenBoard(found, musicInfo as LX.Music.MusicInfoOnline, boardSource)
                } else {
                  openFallback()
                }
              })
              .catch(openFallback)
            return true
          },
          scroll: () => {},
        }
      )
    }, [boards, source, handleOpenBoard, handleOpenPlaylist])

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
            return (
              <SectionHeader title={item.title} trailing={item.trailing} style={styles.section} />
            )
          case 'boards':
            return (
              <View style={styles.gridRow}>
                {item.cards.map(renderBoardCard)}
                {Array.from({ length: columns - item.cards.length }).map((_, index) => (
                  <View key={`gap_${index}`} style={{ width: gridCardWidth }} />
                ))}
              </View>
            )
          case 'playlists':
            return (
              <View style={styles.gridRow}>
                {item.cards.map(renderPlaylistCard)}
                {Array.from({ length: columns - item.cards.length }).map((_, index) => (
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
      [columns, gridCardWidth, loadMorePlaza, renderBoardCard, renderPlaylistCard, t, theme]
    )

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

    useEffect(() => {
      if (!boardSources.length) return
      if (boardSources.some((item) => item.id === source)) return
      setSource(boardSources[0].id)
    }, [boardSources, source])

    useEffect(() => {
      if (topTab !== 'playlists') return
      if (plazaSources.some((item) => item.id === source)) return
      const fallback = plazaSources[0]
      if (fallback) setSource(fallback.id)
    }, [plazaSources, source, topTab])

    const platformItems = topTab === 'playlists' ? plazaSources : boardSources

    const headerControls = useMemo(
      () => (
        <View style={styles.headerControls}>
          <View style={[styles.topRow, fixedTab ? styles.topRowCentered : null]}>
            {fixedTab ? null : (
              <View
                style={[
                  styles.pillBar,
                  {
                    backgroundColor: surface.surface,
                    borderColor: surface.border,
                    borderWidth: StyleSheet.hairlineWidth,
                  },
                ]}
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
                        { backgroundColor: selected ? surface.elevated : 'transparent' },
                      ]}
                    >
                      <Text size={13} color={selected ? theme['c-font'] : theme['c-font-label']}>
                        {tab.name}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
            )}

            <View
              style={[
                styles.platformShell,
                {
                  backgroundColor: surface.surface,
                  borderColor: surface.border,
                  borderWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.pillScroll}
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

          {topTab === 'playlists' ? (
            <View style={styles.sortRow}>
              <View
                style={[
                  styles.sortShell,
                  {
                    backgroundColor: surface.surface,
                    borderColor: surface.border,
                    borderWidth: StyleSheet.hairlineWidth,
                  },
                ]}
              >
                {sorts.length ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.pillScroll}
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
                    { backgroundColor: tagId ? surface.elevated : 'transparent' },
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
      [
        plazaSortId,
        platformItems,
        reloadPlazaWith,
        sorts,
        source,
        tagId,
        tagName,
        surface,
        theme,
        topTab,
        fixedTab,
      ]
    )

    return (
      <>
        <StatusBar />
        <View
          style={styles.container}
          onLayout={(event) => setContainerWidth(event.nativeEvent.layout.width)}
        >
          <PageTopBar
            title={
              fixedTab === 'playlists'
                ? t('nav_plaza_songlist')
                : fixedTab === 'boards'
                  ? t('nav_top')
                  : t('bottom_nav_top')
            }
            subtitle={
              topTab === 'playlists'
                ? `${platformName} · 歌单`
                : `${platformName} · ${t('leaderboard_page_board_count', { num: boards.length })}`
            }
            right={
              topTab === 'playlists' ? (
                <TouchableOpacity
                  activeOpacity={0.6}
                  onPress={() => openListModalRef.current?.show(source)}
                  accessibilityRole="button"
                  accessibilityLabel={t('songlist_open')}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 999,
                    borderWidth: StyleSheet.hairlineWidth,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginLeft: 8,
                    backgroundColor: surface.surface,
                    borderColor: surface.border,
                  }}
                >
                  <Icon name="add_folder" size={17} color={theme['c-font']} />
                </TouchableOpacity>
              ) : undefined
            }
          />

          {headerControls}

          <FlatList
            data={rows}
            renderItem={renderRow}
            keyExtractor={(item) => item.key}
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

        {boardDetail ? (
          <SlideInFromRight onClosed={() => setBoardDetail(null)}>
            {(close) => (
              <BoardDetail
                source={boardDetail.source}
                id={boardDetail.id}
                name={boardDetail.name}
                cover={
                  covers[boardDetail.id.split('__')[1]] ?? firstSongCoverCache.get(boardDetail.id)
                }
                initialScrollToInfo={boardScrollInfo}
                onBack={close}
                onFirstSongCover={handleFirstSongCover}
              />
            )}
          </SlideInFromRight>
        ) : null}
        {playlistDetail ? (
          <SlideInFromRight onClosed={() => setPlaylistDetail(null)}>
            {(close) => (
              <SonglistDetail
                info={playlistDetail}
                onBack={close}
                initialScrollToInfo={playlistScrollInfo}
                /*
                  Playlists keep the collect entry, boards never do. showSubscribeButton only
                  renders for wy/tx, so every other platform shows neither button by design.
                */
                showSubscribe
              />
            )}
          </SlideInFromRight>
        ) : null}
        <OpenListModal
          ref={openListModalRef}
          onOpenId={(id) => {
            setPlaylistDetail({
              id,
              source,
              name: '',
              author: '',
              play_count: undefined,
              img: undefined,
              desc: undefined,
            })
          }}
        />
      </>
    )
  }
)

const styles = createStyle({
  container: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: PAGE.paddingH,
    paddingBottom: 20,
  },
  headerControls: {
    paddingHorizontal: PAGE.paddingH,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  topRowCentered: {
    justifyContent: 'center',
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
    minHeight: 34,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  platformShell: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    padding: 3,
    overflow: 'hidden',
  },
  pillScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pill: {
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
  dialogHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#a8a8a8',
    alignSelf: 'center',
    marginBottom: 10,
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
})
