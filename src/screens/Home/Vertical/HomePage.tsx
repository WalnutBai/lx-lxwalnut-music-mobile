import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react'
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
import { useSettingValue } from '@/store/setting/hook'
import StatusBar from '@/components/common/StatusBar'
import HorizontalRow, { type HorizontalRowType } from '@/components/section/HorizontalRow'
import SectionHeader from '@/components/section/SectionHeader'
import PageTopBar from './PageTopBar'
// 竖版歌单卡（首页推荐歌单 + 榜单歌单广场共用这一份）
import GridCard from './PlaylistGridCard'
import { CARD, FONT, PAGE, RADIUS } from '@/theme/sectionMetrics'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { useSurface, useTheme } from '@/store/theme/hook'
import { setTempList, setActiveList } from '@/core/list'
import { recommendStreamListId, startRecommendStream } from '@/core/recommendStream'
import { getActiveNavId, registerListLocator } from '@/core/listLocator'
import { clearPlayedList } from '@/core/player/playedList'
import { playList } from '@/core/player/player'
import { LIST_IDS } from '@/config/constant'

import { toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import songlistState, { type ListInfoItem } from '@/store/songlist/state'
import SonglistDetail from '@/screens/SonglistDetail'
import BoardDetail from '@/screens/Home/Views/Leaderboard/BoardDetail'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import {
  BOARD_ROW_LIMIT,
  RICH_SOURCES,
  cachedFeed,
  cacheSnapshot,
  canReuseSnapshot,
  currentLoginMark,
  emptyFeed,
  fetchFeed,
  hasContent,
  invalidate,
  isLoaded,
  loadForFirstFrame,
  loadedMarkOf,
  markLoaded,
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

/*
  Every block on this page that can start playback owns a stable list key, and
  registers a locator under the same key, so long-press locating can come back
  here instead of guessing from the raw list id.
*/
const homeSectionListId = (source: string, section: string) => `home__${source}__${section}`
const homeCardListId = (source: string, id: string) => `home_card__${source}__${id}`

const SONG_SECTIONS = ['newSongs', 'homeRecommend', 'kugouRecommend'] as const
type SongSectionKey = (typeof SONG_SECTIONS)[number]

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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: scaleSizeW(5),
    paddingRight: scaleSizeW(PAGE.paddingH),
  },
  topBarTitle: { flex: 1, marginLeft: scaleSizeW(14), fontWeight: '500' },
  listContent: { paddingTop: scaleSizeH(PAGE.scrollPaddingTop) },
  sectionHeader: {
    paddingHorizontal: scaleSizeW(PAGE.paddingH),
  },
  chipsWrap: { paddingTop: 6, paddingBottom: 4, alignItems: 'center' },
  chipsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    // 与云盘 / 搜索 / 下载页的胶囊统一：全圆角 + 裁圆（原来 radius 20 且不裁，边缘会露直角）
    borderRadius: 999,
    padding: 3,
    overflow: 'hidden',
  },
  chip: {
    height: 34,
    borderRadius: 999,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemColumn: { justifyContent: 'flex-start' },
  skeletonRow: { flexDirection: 'row', paddingHorizontal: scaleSizeW(PAGE.paddingH) },
  nameText: {
    marginTop: 6,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  nameTextSub: {
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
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
  countBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.42)',
    paddingHorizontal: scaleSizeW(7),
    paddingVertical: 2,
  },
  skeletonBar: { height: 10, borderRadius: 5, marginTop: 6 },
  artistAvatar: { borderRadius: PX.artistAvatar / 2 },
  artistName: { marginTop: 5 },
})

const chunk2 = <T,>(arr: T[]): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += 2) out.push(arr.slice(i, i + 2))
  return out
}

type Props = {
  onOpenBoards?: (tab: 'boards' | 'playlists') => void
  onOpenAlbum?: (album: AlbumCard) => void
  onOpenArtist?: (artist: ArtistCard) => void
  onOpenMv?: (mv: MvCard) => void
}

type Section =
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

const HomePage = ({ onOpenBoards, onOpenAlbum, onOpenArtist, onOpenMv }: Props) => {
  const theme = useTheme()
  const surface = useSurface()
  const t = useI18n()

  const [source, setSource] = useState<FeedSource>('wy')
  const [feed, setFeed] = useState<HomeFeedSnapshot>(() => emptyFeed('wy'))
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshTick, setRefreshTick] = useState(0)
  const handledTickRef = useRef(0)
  /** 最新一次手动刷新序号（供「切平台」effect 读取，避免把它加进 deps 造成重复执行） */
  const refreshTickRef = useRef(refreshTick)
  refreshTickRef.current = refreshTick
  /**
   * 「这个平台的本地方案已经读过了」——**按平台记，不是进程内只读一次**。
   *
   * 之前是布尔值：首屏（网易）读完之后就被置 true，用户切到企鹅/酷狗时 hydration 直接跳过，
   * 那几个平台即使磁盘里有快照也读不出来 → 每次切过去都是空白+重新拉，这正是
   * 「5 个平台都没保留任何数据」的直接原因（2026-11-03）。
   */
  const hydratedRef = useRef<FeedSource | null>(null)
  const [openPlaylist, setOpenPlaylist] = useState<ListInfoItem | null>(null)
  const [playlistScrollInfo, setPlaylistScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)
  const [boardDetail, setBoardDetail] = useState<{
    id: string
    name: string
    cover?: string
  } | null>(null)
  const [boardScrollInfo, setBoardScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)
  const [detail, setDetail] = useState<{
    id: string
    title: string
    subtitle: string
    songs: OnlineSong[]
    cover?: string
  } | null>(null)
  const [detailScrollInfo, setDetailScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)
  const homeListRef = useRef<FlatList<Section>>(null)
  const rowRefs = useRef<Record<string, MutableRefObject<HorizontalRowType | null>>>({})
  const openCardDetail = useCallback(
    (
      listId: string,
      next: { title: string; subtitle: string; songs: OnlineSong[]; cover?: string },
      scrollInfo: LX.Music.MusicInfoOnline | null = null
    ) => {
      const slot = songlistState.listDetailInfo
      slot.id = listId
      slot.source = feed.source
      slot.total = next.songs.length
      slot.list = next.songs as unknown as LX.Music.MusicInfoOnline[]
      setDetailScrollInfo(scrollInfo)
      setDetail({ id: listId, ...next })
    },
    [feed.source]
  )
  const cardDetailInfo = useMemo<ListInfoItem>(
    () => ({
      id: detail?.id ?? '',
      source: feed.source,
      name: detail?.title ?? '',
      author: detail?.subtitle.split('·')[0].trim() ?? '',
      img: detail?.cover,
    }),
    [detail, feed.source]
  )
  const safeBottom = useBottomPlayerSafePadding()
  const platformVisibility = useSettingValue('online.platformVisibility')
  const sources = useMemo(() => visibleFeedSources(), [platformVisibility])
  useEffect(() => {
    if (!sources.length) return
    if (!sources.some((s) => s.id === source)) setSource(sources[0].id)
  }, [sources, source])
  const playingRef = useRef(false)
  const showSkeleton = !hasContent(feed)

  useEffect(() => {
    let mounted = true
    void (async () => {
      // 每个平台各读一次它的本地快照：内存 → 磁盘（不看新鲜度，先出内容、不闪空白）
      if (hydratedRef.current !== source) {
        const fromMemory = cachedFeed(source)
        const first = fromMemory ?? (await loadForFirstFrame(source))
        if (mounted && first && first.source === source) {
          setFeed(first)
          if (!fromMemory) {
            // 磁盘快照先垫进内存：切回来不用再读盘，且过会儿重新拉取时是「在它上面更新」
            cacheSnapshot(first)
            // 当天 + 同一登录身份 → 直接算已固化，本次一个接口都不打（样式 B）
            if (canReuseSnapshot(source, first)) markLoaded(source, first)
          }
        }
        hydratedRef.current = source
      }
      if (!mounted) return
      if (
        refreshTick === handledTickRef.current &&
        isLoaded(source) &&
        loadedMarkOf(source) === currentLoginMark(source) &&
        hasContent(cachedFeed(source) ?? emptyFeed(source))
      )
        return
      setBusy(true)
      try {
        const data = await fetchFeed(source)
        if (!mounted) return
        if (!hasContent(data)) return
        // saveFeed 会把「这次空掉的区块」用上次的内容补上（样式 B → C 的增量更新），
        // 界面必须渲染它返回的那一份，否则显示会比缓存里少几块
        setFeed(saveFeed(data))
      } catch (e: any) {
        if (!mounted) return
        if (!hasContent(cachedFeed(source) ?? emptyFeed(source)))
          toast(e?.message ?? t('home_load_failed'))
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
    // ⚠️ 不要在这里重置 hydratedRef：本 effect 在「首帧 effect」之后执行，
    // 重置会把刚做的 hydration 判定抹掉（顺序见上面那个 effect 的注释）。
    /*
      手动刷新序号也在这里对齐到「当前值」而不是 0：
      用户上半小时里下拉过一次（tick=1），切到别的平台时若把它归零，那道固化守卫就会因为
      `tick !== handled` 立刻真拉一遍 —— 明明本地快照还在当天有效期内。
    */
    handledTickRef.current = refreshTickRef.current
    setFeed(cachedFeed(source) ?? emptyFeed(source))
  }, [source])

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

  const handleLongPressChip = useCallback(
    (id: FeedSource, label: string) => {
      invalidate(id)
      if (id === source) setRefreshTick((v) => v + 1)
      toast(t('home_refreshing_recommend', { label }))
    },
    [source]
  )

  const playSongs = useCallback(
    async (songs: OnlineSong[], startIndex = 0, section: SongSectionKey = 'newSongs') => {
      if (playingRef.current || !songs.length) return
      playingRef.current = true
      try {
        await setTempList(homeSectionListId(feed.source, section), songs)
        clearPlayedList()
        setActiveList(LIST_IDS.TEMP)
        void playList(LIST_IDS.TEMP, startIndex)
      } catch (e: any) {
        toast(t('play_failed_detail', { message: e?.message ?? e }))
      } finally {
        playingRef.current = false
      }
    },
    [feed.source]
  )

  const openBoard = useCallback(
    (b: BoardCard, scrollInfo: LX.Music.MusicInfoOnline | null = null) => {
      setBoardScrollInfo(scrollInfo)
      setBoardDetail({ id: `${feed.source}__${b.bangid}`, name: b.name, cover: b.cover })
    },
    [feed.source]
  )

  const openPlaylistTarget = useCallback(
    (info: ListInfoItem, scrollInfo: LX.Music.MusicInfoOnline | null = null) => {
      setPlaylistScrollInfo(scrollInfo)
      // Plugins may omit `source`; fill it in so the play-list key matches the locator key.
      setOpenPlaylist(info.source ? info : { ...info, source: feed.source })
    },
    [feed.source]
  )

  const sections = useMemo<Section[]>(() => {
    const list: Section[] = []
    if (RICH_SOURCES.includes(feed.source)) {
      if (feed.featureCards.length) list.push({ key: 'feature', cards: feed.featureCards })
      else if (showSkeleton) list.push({ key: 'skeleton', kind: 'feature' })
    }
    if (feed.playlists.length) list.push({ key: 'playlists', items: feed.playlists })
    else if (showSkeleton) list.push({ key: 'skeleton', kind: 'square' })
    if (feed.boards.length) list.push({ key: 'boards', items: feed.boards })
    if (feed.source !== 'tx') {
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
  }, [feed, showSkeleton])
  const sectionsRef = useRef<Section[]>(sections)
  sectionsRef.current = sections

  const scrollToSection = useCallback((key: string) => {
    const index = sectionsRef.current.findIndex((item) => item.key === key)
    if (index < 0) return
    try {
      homeListRef.current?.scrollToIndex({ index, viewPosition: 0, animated: true })
    } catch {}
  }, [])

  useEffect(() => {
    const navId = 'nav_love' as const
    const isActive = () => getActiveNavId() === 'nav_love'
    const unregisterAll: Array<() => void> = []

    const songsOf = (key: SongSectionKey): OnlineSong[] => {
      const section = sections.find((item) => item.key === key)
      return section && 'songs' in section ? section.songs : []
    }

    for (const key of SONG_SECTIONS) {
      unregisterAll.push(
        registerListLocator(homeSectionListId(feed.source, key), {
          navId,
          isActive,
          scroll: (musicInfo) => {
            scrollToSection(key)
            const index = songsOf(key).findIndex((song) => song.id === musicInfo.id)
            if (index < 0) return false
            rowRefs.current[key]?.current?.scrollToIndex(index)
            return true
          },
        })
      )
    }

    for (const card of feed.featureCards) {
      if (!card.stream) continue
      const cardIndex = feed.featureCards.findIndex((item) => item.id === card.id)
      unregisterAll.push(
        registerListLocator(recommendStreamListId(card.stream), {
          navId,
          isActive,
          scroll: () => {
            scrollToSection('feature')
            rowRefs.current.feature?.current?.scrollToIndex(cardIndex)
          },
        })
      )
    }

    const targets = new Map<string, (musicInfo: LX.Music.MusicInfo) => void>()
    for (const card of feed.featureCards) {
      if (card.stream) continue
      if (card.playlist) {
        const info = card.playlist
        targets.set(String(`${info.source ?? feed.source}__${info.id}`), (musicInfo) =>
          openPlaylistTarget(info, musicInfo as LX.Music.MusicInfoOnline)
        )
      } else {
        const listId = homeCardListId(feed.source, card.id)
        targets.set(listId, (musicInfo) =>
          openCardDetail(
            listId,
            {
              title: card.label,
              subtitle: t('home_card_subtitle', { num: card.songs.length }),
              songs: card.songs,
              cover: card.cover,
            },
            musicInfo as LX.Music.MusicInfoOnline
          )
        )
      }
    }
    for (const playlist of feed.playlists) {
      targets.set(String(`${playlist.source ?? feed.source}__${playlist.id}`), (musicInfo) =>
        openPlaylistTarget(playlist, musicInfo as LX.Music.MusicInfoOnline)
      )
    }
    for (const board of feed.boards) {
      targets.set(`${feed.source}__${board.bangid}`, (musicInfo) =>
        openBoard(board, musicInfo as LX.Music.MusicInfoOnline)
      )
    }
    for (const [listId, open] of targets) {
      unregisterAll.push(
        registerListLocator(listId, {
          navId,
          isActive,
          activate: (musicInfo) => {
            open(musicInfo)
            return true
          },
          scroll: () => {},
        })
      )
    }

    return () => {
      unregisterAll.forEach((unregister) => unregister())
    }
  }, [feed, sections, openBoard, openCardDetail, openPlaylistTarget, scrollToSection, t])

  const renderSongSmall = useCallback(
    (songs: OnlineSong[], section: SongSectionKey) =>
      ({ item, index }: { item: OnlineSong; index: number }) => (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => void playSongs(songs, index, section)}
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
    (songs: OnlineSong[], section: SongSectionKey) =>
      ({ item, index }: { item: OnlineSong; index: number }) => (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => void playSongs(songs, index, section)}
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
        if (card.stream) {
          void startRecommendStream(card.stream, card.label, card.songs).catch((e: any) => {
            toast(t('play_failed_detail', { message: e?.message ?? e }))
          })
          return
        }
        if (card.playlist) openPlaylistTarget(card.playlist)
        else
          openCardDetail(homeCardListId(feed.source, card.id), {
            title: card.label,
            subtitle: t('home_card_subtitle', { num: card.songs.length }),
            songs: card.songs,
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
              <Icon name={iconName} size={18} color={card.background} />
            </View>
          </View>
        </TouchableOpacity>
      )
    },
    [feed.source, openCardDetail, openPlaylistTarget, t]
  )

  /*
    竖版歌单卡统一走 `PlaylistGridCard`（与榜单页同一个组件）。
    原来是首页自己内联一套（标题 `c-primary-font`、1 行），榜单另一套 —— 用户要求「所有歌单一套代码」。
  */
  const renderPlaylist = useCallback(
    ({ item: p }: { item: ListInfoItem }) => (
      <GridCard
        name={p.name}
        cover={p.img}
        playCount={p.total ? t('my_page_count_tracks', { num: p.total }) : undefined}
        width={PX.square}
        onPress={() => openPlaylistTarget(p)}
      />
    ),
    [t, openPlaylistTarget]
  )

  // 榜单卡同样走 `PlaylistGridCard`（与榜单页同一个组件）
  const renderBoard = useCallback(
    ({ item: b }: { item: BoardCard }) => (
      <GridCard
        name={b.name}
        cover={b.cover}
        width={PX.square}
        onPress={() => void openBoard(b)}
      />
    ),
    [openBoard]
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
        <Text
          size={FONT.cardSubtitle}
          color={theme['c-primary-font']}
          numberOfLines={1}
          style={S.nameTextSub}
        >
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

  const rowRefOf = useCallback((key: string) => {
    let ref = rowRefs.current[key]
    if (!ref) {
      ref = { current: null }
      rowRefs.current[key] = ref
    }
    return ref
  }, [])

  const renderSection: ListRenderItem<Section> = useCallback(
    ({ item }) => {
      const content = (() => {
        switch (item.key) {
          case 'feature':
            return (
              <HorizontalRow
                rowRef={rowRefOf('feature')}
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
                  title={t('home_section_recommend_playlists')}
                  actionLabel={onOpenBoards ? t('home_more_playlists') : undefined}
                  onPressAction={onOpenBoards ? () => onOpenBoards('playlists') : undefined}
                  style={S.sectionHeader}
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
                  title={t('home_section_recommend_boards')}
                  actionLabel={onOpenBoards ? t('leaderboard_page_more') : undefined}
                  onPressAction={onOpenBoards ? () => onOpenBoards('boards') : undefined}
                  style={S.sectionHeader}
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
                <SectionHeader title={t('home_section_new_songs')} style={S.sectionHeader} />
                {item.skeleton ? (
                  renderSkeletonRow('song')
                ) : (
                  <HorizontalRow
                    rowRef={rowRefOf('newSongs')}
                    data={item.songs}
                    keyExtractor={(s) => `${s.source}__${s.meta?.songId ?? s.id}`}
                    renderItem={renderSongFeature(item.songs, 'newSongs')}
                    itemWidth={CARD.songFeature}
                  />
                )}
              </View>
            )
          case 'homeRecommend':
            return (
              <View>
                <SectionHeader title={t('home_section_recommend')} style={S.sectionHeader} />
                {item.skeleton ? (
                  renderSkeletonRow('small')
                ) : (
                  <HorizontalRow
                    rowRef={rowRefOf('homeRecommend')}
                    data={item.songs}
                    keyExtractor={(s) => `${s.source}__${s.meta?.songId ?? s.id}`}
                    renderItem={renderSongSmall(item.songs, 'homeRecommend')}
                    itemWidth={CARD.songSmall}
                  />
                )}
              </View>
            )
          case 'newAlbums':
            return (
              <View>
                <SectionHeader title={t('home_section_new_albums')} style={S.sectionHeader} />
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
                <SectionHeader title={t('home_section_song_recommend')} style={S.sectionHeader} />
                {item.skeleton ? (
                  renderSkeletonRow('small')
                ) : (
                  <HorizontalRow
                    rowRef={rowRefOf('kugouRecommend')}
                    data={item.songs}
                    keyExtractor={(s) => `${s.source}__${s.meta?.songId ?? s.id}`}
                    renderItem={renderSongSmall(item.songs, 'kugouRecommend')}
                    itemWidth={CARD.songSmall}
                  />
                )}
              </View>
            )
          case 'artists':
            return (
              <View>
                <SectionHeader title={t('home_section_hot_artists')} style={S.sectionHeader} />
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
                <SectionHeader title={t('home_section_mv')} style={S.sectionHeader} />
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
      })()

      return content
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
      rowRefOf,
    ]
  )

  return (
    <>
      <StatusBar />
      <View style={S.container}>
        <PageTopBar title={t('bottom_nav_home')} />
        <View style={S.chipsWrap}>
          <View
            style={[
              S.chipsPill,
              {
                backgroundColor: surface.surface,
                borderColor: surface.border,
                borderWidth: StyleSheet.hairlineWidth,
              },
            ]}
          >
            {sources.map(({ id, label }) => {
              const selected = id === source
              return (
                <TouchableOpacity
                  key={id}
                  activeOpacity={0.8}
                  onPress={() => setSource(id)}
                  onLongPress={() => handleLongPressChip(id, label)}
                  delayLongPress={400}
                  style={[S.chip, { backgroundColor: selected ? surface.elevated : 'transparent' }]}
                >
                  <Text
                    size={FONT.cardTitle + 1}
                    color={selected ? theme['c-font'] : theme['c-font-label']}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>
        </View>

        <FlatList
          ref={homeListRef}
          data={sections}
          keyExtractor={(s, i) => `${s.key}-${i}`}
          renderItem={renderSection}
          contentContainerStyle={[S.listContent, { paddingBottom: safeBottom }]}
          ItemSeparatorComponent={() => <View style={{ height: scaleSizeH(PAGE.sectionGapV) }} />}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          initialNumToRender={4}
          maxToRenderPerBatch={3}
          windowSize={5}
          // Sections have variable heights: land near the target, then align exactly once it exists.
          onScrollToIndexFailed={(info) => {
            homeListRef.current?.scrollToOffset({
              offset: info.averageItemLength * info.index,
              animated: true,
            })
            setTimeout(() => {
              try {
                homeListRef.current?.scrollToIndex({
                  index: info.index,
                  viewPosition: 0,
                  animated: true,
                })
              } catch {}
            }, 300)
          }}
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
            initialScrollToInfo={playlistScrollInfo}
          />
        </View>
      ) : null}
      {boardDetail ? (
        <BoardDetail
          source={feed.source}
          id={boardDetail.id}
          name={boardDetail.name}
          cover={boardDetail.cover}
          initialScrollToInfo={boardScrollInfo}
          onBack={() => setBoardDetail(null)}
        />
      ) : null}
      {detail ? (
        <View style={[StyleSheet.absoluteFill, { zIndex: 2 }]}>
          <SonglistDetail
            info={cardDetailInfo}
            onBack={() => setDetail(null)}
            initialScrollToInfo={detailScrollInfo}
            useLocalData
            localMusics={detail.songs as unknown as LX.Music.MusicInfoOnline[]}
          />
        </View>
      ) : null}
    </>
  )
}

const Cover = memo(
  ({ url, w, h, radius }: { url?: string; w: number; h: number; radius: number }) => {
    const theme = useTheme()
    const [failed, setFailed] = useState(false)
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

export default memo(HomePage)
