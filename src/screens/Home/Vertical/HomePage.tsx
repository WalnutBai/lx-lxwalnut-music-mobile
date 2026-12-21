import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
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
import { useWySubscribedPlaylists, useWyUid } from '@/store/user/hook'
import { startWyHeartbeat } from '@/screens/Home/Views/MyPlaylist/heartbeat'
import StatusBar from '@/components/common/StatusBar'
import HorizontalRow, { type HorizontalRowType } from '@/components/section/HorizontalRow'
import SectionHeader from '@/components/section/SectionHeader'
import PageTopBar from './PageTopBar'
import { renderProbe } from '@/utils/drawerPerfProbe'

import GridCard from './PlaylistGridCard'
import { CARD, FONT, PAGE, RADIUS } from '@/theme/sectionMetrics'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { useSurface, useTheme } from '@/store/theme/hook'
import { setTempList, setActiveList } from '@/core/list'
import { updateSetting } from '@/core/common'
import {
  getDailyRecommendation,
  getQQDailyCandidatesSnapshot,
  getRecommendationDayKey,
  subscribeQQDailyCandidates,
} from '@/core/dailyRecommendation'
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
import SlideInFromRight from '@/components/common/SlideInFromRight'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import StylizedRecModal from './StylizedRecModal'
import RoamModal from './RoamModal'
import { useRecommendationDay } from './recommendationDay'
import { loadStylizedSelection, stylizedLabelOf, type StylizedSelection } from './stylizedRec'
import { roamLabelOf, type RoamSelection } from './roamRec'
import PersonalDailySection from '@/features/personal-daily/ui/PersonalDailySection'
import {
  isPersonalDailyEnabled,
  subscribePersonalDailyEnabled,
} from '@/features/personal-daily/core/deps'
import type { MusicInfo as PersonalDailyMusicInfo } from '@/features/personal-daily/core/personalDailyRec'
import {
  BOARD_ROW_LIMIT,
  FEATURE_CARD_BG,
  RICH_SOURCES,
  applyFeedUpdate,
  cachedFeed,
  currentLoginMark,
  emptyFeed,
  fetchFeed,
  fetchWyDailySongs,
  fetchWyRoamSongs,
  fetchWyStylizedSongs,
  hasContent,
  invalidate,
  loadForFirstFrame,
  saveFeed,
  visibleFeedSources,
  type AlbumCard,
  type ArtistCard,
  type BoardCard,
  type FeatureCard,
  type FeedBlock,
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
const PERSONAL_DAILY_LIST_ID = 'personal-daily'

const DAILY_CARD_ID = 'wy:每日推荐'
const DAILY_CARD_LABEL = '每日推荐'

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
  errorRow: { paddingVertical: scaleSizeH(16), alignItems: 'center' },
  chipsWrap: { paddingTop: 6, paddingBottom: 4, alignItems: 'center' },
  chipsPill: {
    flexDirection: 'row',
    alignItems: 'center',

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
  actionHeart: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: scaleSizeH(44),
  },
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
  cardPill: {
    position: 'absolute',
    top: scaleSizeW(10),
    right: scaleSizeW(10),
    maxWidth: '52%',
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: scaleSizeW(8),
    paddingVertical: 3,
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
  recBar: { flexDirection: 'row', alignItems: 'center' },
  recPill: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: 5,
    marginLeft: 8,
  },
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
  | { key: 'recBar' }
  | { key: 'personalDaily' }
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
  | { key: 'blockError'; block: FeedBlock }

const HomePage = ({ onOpenBoards, onOpenAlbum, onOpenArtist, onOpenMv }: Props) => {
  renderProbe('home-list')
  const theme = useTheme()
  const surface = useSurface()
  const t = useI18n()

  const storedSource = useSettingValue('common.homeFeedSource') as FeedSource
  /*
    First frame comes from the in-memory snapshot. This page is remounted whenever the
    home surface is rebuilt (landscape mode switches pages), and starting from an empty
    feed meant a full skeleton + list rebuild on every return instead of an instant paint.
  */
  /** Snapshot that belongs to the account currently logged in on that platform. */
  const weldedFeed = (src: FeedSource): HomeFeedSnapshot | null => {
    const snapshot = cachedFeed(src)
    if (!snapshot || snapshot.source !== src) return null
    return (snapshot.loginMark ?? '') === currentLoginMark(src) ? snapshot : null
  }
  const [rawFeed, setFeed] = useState<HomeFeedSnapshot>(() => {
    const visible = visibleFeedSources()
    const initial = visible.some((item) => item.id === storedSource)
      ? storedSource
      : (visible[0]?.id ?? storedSource)
    return weldedFeed(initial) ?? emptyFeed(initial)
  })
  // Account-sensitive personalized data must never render under a different login.
  const rawFeedLoginMark = currentLoginMark(rawFeed.source)
  const qqDaily = useSyncExternalStore(subscribeQQDailyCandidates, getQQDailyCandidatesSnapshot)
  const today = useRecommendationDay()
  const feed = useMemo(() => {
    if ((rawFeed.loginMark ?? '') !== rawFeedLoginMark) return emptyFeed(rawFeed.source)
    if (rawFeed.source !== 'tx') {
      return rawFeed.dailyDay && rawFeed.dailyDay !== today
        ? {
            ...rawFeed,
            featureCards: rawFeed.featureCards.filter((card) => card.label !== '每日推荐'),
          }
        : rawFeed
    }
    if (!qqDaily?.playlistIds.length) return rawFeed
    const existing = rawFeed.featureCards.find((item) => item.label === '每日推荐')
    const card: FeatureCard = {
      id: 'tx:每日推荐',
      label: '每日推荐',
      songs: existing?.songs ?? [],
      cover: existing?.cover ?? '',
      background: FEATURE_CARD_BG.daily,
      qqDaily: true,
    }
    return {
      ...rawFeed,
      featureCards: [card, ...rawFeed.featureCards.filter((item) => item.label !== '每日推荐')],
    }
  }, [rawFeed, rawFeedLoginMark, qqDaily, today])
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [refreshRequest, setRefreshRequest] = useState<{ source: FeedSource; loginMark: string }>()
  const handledRefreshRef = useRef<typeof refreshRequest>(undefined)
  const qqDailyRequestRef = useRef(0)

  const feedRef = useRef(feed)
  feedRef.current = feed
  const dailySongsRef = useRef<OnlineSong[]>([])
  const dailyTokenRef = useRef(0)
  const userCardsRef = useRef<Map<string, FeatureCard>>(new Map())
  const [recBusy, setRecBusy] = useState(false)
  const [stylizedActive, setStylizedActive] = useState(false)
  const [stylizedSelection, setStylizedSelection] = useState<StylizedSelection | null>(null)
  const [stylizedVisible, setStylizedVisible] = useState(false)
  const [roamVisible, setRoamVisible] = useState(false)
  const [roamBusy, setRoamBusy] = useState(false)
  const [openPlaylist, setOpenPlaylist] = useState<ListInfoItem | null>(null)
  const [playlistScrollInfo, setPlaylistScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(
    null
  )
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
  const wyCookie = useSettingValue('common.wy_cookie')
  useSettingValue('common.tx_cookie')
  useSettingValue('common.kg_cookie')
  const wyPlaylists = useWySubscribedPlaylists()
  const wyUid = useWyUid()
  const sources = useMemo(() => visibleFeedSources(), [platformVisibility])
  /*
    The selected platform is a setting, not component state: the home page lives inside
    the nav pager and is remounted on every launch (and on nav switches), so a local
    `useState('wy')` made the feed snap back to NetEase no matter what the user picked.
  */
  const source = useMemo<FeedSource>(() => {
    if (sources.some((item) => item.id === storedSource)) return storedSource
    return sources[0]?.id ?? storedSource
  }, [sources, storedSource])
  const loginMark = currentLoginMark(source)
  const activeHomeRef = useRef({ source, loginMark })
  activeHomeRef.current = { source, loginMark }
  useEffect(
    () => () => {
      qqDailyRequestRef.current += 1
    },
    []
  )

  const setSource = useCallback((id: FeedSource) => {
    updateSetting({ 'common.homeFeedSource': id })
  }, [])
  const playingRef = useRef(false)
  const showSkeleton =
    (!hasContent(feed) || feed.source !== source) && !(loadFailed && feed.source === source)

  useEffect(() => {
    let mounted = true
    void (async () => {
      /*
        The welded snapshot is already in memory (preloaded from disk during app init), so
        the first frame needs no read and no request. The disk read below only covers the
        very first launch after the snapshot key changed.
      */
      if (!cachedFeed(source)) {
        const fromDisk = await loadForFirstFrame(source)
        if (
          mounted &&
          fromDisk &&
          fromDisk.source === source &&
          (fromDisk.loginMark ?? '') === currentLoginMark(source)
        )
          setFeed(fromDisk)
      }
      if (!mounted) return
      const force =
        refreshRequest?.source === source &&
        refreshRequest.loginMark === loginMark &&
        refreshRequest !== handledRefreshRef.current
      if (force) handledRefreshRef.current = refreshRequest
      const tokenAtStart = dailyTokenRef.current
      setBusy(true)
      try {
        const data = await fetchFeed(source, force)
        if (!mounted || (data.loginMark ?? '') !== currentLoginMark(source)) return
        if (!hasContent(data)) {
          setLoadFailed(true)
          return
        }

        setLoadFailed(false)
        const stored = data
        const overrides =
          dailyTokenRef.current !== tokenAtStart && userCardsRef.current.size
            ? userCardsRef.current
            : null
        if (overrides) {
          userCardsRef.current = new Map()
          const featureCards = stored.featureCards.map((card) => overrides.get(card.id) ?? card)
          for (const [id, card] of overrides) {
            if (!featureCards.some((item) => item.id === id)) featureCards.unshift(card)
          }
          const withOverrides = saveFeed({ ...stored, featureCards })
          setFeed((prev) => applyFeedUpdate(prev, withOverrides))
          return
        }
        setFeed((prev) => applyFeedUpdate(prev, stored))
        setStylizedActive(false)
      } catch (e: any) {
        if (!mounted) return
        setLoadFailed(true)
        if (!hasContent(cachedFeed(source) ?? emptyFeed(source)))
          toast(e?.message ?? t('home_load_failed'))
      } finally {
        if (mounted) setBusy(false)
      }
    })()
    return () => {
      mounted = false
    }
  }, [source, loginMark, refreshRequest, today])

  useEffect(() => {
    setLoadFailed(false)
    qqDailyRequestRef.current += 1
    dailySongsRef.current = []
    userCardsRef.current.clear()
    setDetail(null)
    setOpenPlaylist(null)
    setBoardDetail(null)
    /*
      Platform switch: show that platform's welded snapshot immediately. The feed of the
      platform being left is never blanked, and an empty feed is only used when this
      platform has no snapshot at all (first launch).
    */
    setFeed((prev) => {
      if (prev.source === source && (prev.loginMark ?? '') === loginMark && hasContent(prev))
        return prev
      return weldedFeed(source) ?? emptyFeed(source)
    })
  }, [source, loginMark])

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
    setRefreshRequest({ source, loginMark })
  }, [source, loginMark])

  const handleRetryLoad = useCallback(() => {
    setLoadFailed(false)
    setRefreshRequest({ source, loginMark })
  }, [source, loginMark])

  useEffect(() => {
    void loadStylizedSelection().then((saved) => {
      if (saved) setStylizedSelection(saved)
    })
  }, [])

  useEffect(() => {
    if (stylizedActive) return
    const card = feed.featureCards.find((item) => item.id === DAILY_CARD_ID)
    if (card && !card.stylized && card.songs.length) {
      dailySongsRef.current = card.songs
    }
  }, [feed, stylizedActive])

  const stylizedRestoredRef = useRef(false)
  useEffect(() => {
    if (stylizedRestoredRef.current) return
    const card = feed.featureCards.find((item) => item.id === DAILY_CARD_ID)
    if (!card) return
    stylizedRestoredRef.current = true
    if (card.stylized) setStylizedActive(true)
  }, [feed])

  const applyDailyCard = useCallback((songs: OnlineSong[], label: string, stylized = false) => {
    const prev = feedRef.current
    const card: FeatureCard = {
      id: DAILY_CARD_ID,
      label,
      songs,
      cover: songs.find((song) => song.meta?.picUrl)?.meta.picUrl ?? '',
      background: FEATURE_CARD_BG.daily,
      stylized,
    }
    const exists = prev.featureCards.some((item) => item.id === DAILY_CARD_ID)
    const featureCards = exists
      ? prev.featureCards.map((item) => (item.id === DAILY_CARD_ID ? card : item))
      : [card, ...prev.featureCards]
    dailyTokenRef.current += 1
    userCardsRef.current.set(card.id, card)
    setFeed(saveFeed({ ...prev, featureCards }))
  }, [])

  const loadStylized = useCallback(
    async (selection: StylizedSelection) => {
      if (!wyCookie) {
        toast(t('platform_login_first'))
        return
      }
      setRecBusy(true)
      try {
        const songs = await fetchWyStylizedSongs(selection)
        if (!songs.length) {
          toast(t('no_content_available'))
          return
        }
        applyDailyCard(songs, DAILY_CARD_LABEL, true)
        setStylizedActive(true)
      } catch (err: any) {
        toast(t('load_failed_colon', { message: err?.message ?? err }))
      } finally {
        setRecBusy(false)
      }
    },
    [applyDailyCard, t, wyCookie]
  )

  const handleRefreshDaily = useCallback(async () => {
    if (!wyCookie) {
      toast(t('platform_login_first'))
      return
    }
    setRecBusy(true)
    try {
      const songs = await fetchWyDailySongs()
      if (!songs.length) {
        toast(t('no_content_available'))
        return
      }
      dailySongsRef.current = songs
      applyDailyCard(songs, DAILY_CARD_LABEL)
    } catch (err: any) {
      toast(t('load_failed_colon', { message: err?.message ?? err }))
    } finally {
      setRecBusy(false)
    }
  }, [applyDailyCard, t, wyCookie])

  const handleOpenStylized = useCallback(() => {
    if (!wyCookie) {
      toast(t('platform_login_first'))
      return
    }
    setStylizedVisible(true)
  }, [t, wyCookie])

  const handleBackToDefault = useCallback(() => {
    setStylizedActive(false)
    if (dailySongsRef.current.length) applyDailyCard(dailySongsRef.current, DAILY_CARD_LABEL)
    else void handleRefreshDaily()
  }, [applyDailyCard, handleRefreshDaily])

  const handleConfirmStylized = useCallback(
    (selection: StylizedSelection) => {
      setStylizedVisible(false)
      setStylizedSelection(selection)
      void loadStylized(selection)
    },
    [loadStylized]
  )

  const handleStartHeartbeat = useCallback(() => {
    if (!wyCookie) {
      toast(t('platform_login_first'))
      return
    }
    const liked = wyPlaylists.find((item) => item.name.endsWith('喜欢的音乐'))
    void startWyHeartbeat(liked?.id ?? '', String(wyUid ?? ''), String(wyCookie))
  }, [t, wyCookie, wyPlaylists, wyUid])

  const roamCard = useMemo(
    () => feed.featureCards.find((card) => card.stream === 'wyRoam'),
    [feed.featureCards]
  )

  const roamSelection = useMemo<RoamSelection>(() => {
    const scene = roamCard?.streamContext?.scene ?? ''
    return {
      mode: roamCard?.streamContext?.mode ?? (scene ? 'SCENE_RCMD' : 'DEFAULT'),
      submode: scene,
    }
  }, [roamCard])

  const handleOpenRoam = useCallback(() => {
    if (!wyCookie) {
      toast(t('platform_login_first'))
      return
    }
    setRoamVisible(true)
  }, [t, wyCookie])

  const handleConfirmRoam = useCallback(
    async (selection: RoamSelection) => {
      setRoamVisible(false)
      setRoamBusy(true)
      try {
        const songs = await fetchWyRoamSongs(selection)
        if (!songs.length) {
          toast(t('no_content_available'))
          return
        }
        const prev = feedRef.current
        const index = prev.featureCards.findIndex((card) => card.stream === 'wyRoam')
        if (index < 0) return
        const old = prev.featureCards[index]
        const featureCards = prev.featureCards.slice()
        const roamCard: FeatureCard = {
          ...old,
          songs,
          cover: songs.find((song) => song.meta?.picUrl)?.meta.picUrl ?? old.cover,
          streamContext: { ...old.streamContext, mode: selection.mode, scene: selection.submode },
        }
        featureCards[index] = roamCard
        dailyTokenRef.current += 1
        userCardsRef.current.set(roamCard.id, roamCard)
        setFeed(saveFeed({ ...prev, featureCards }))
      } catch (err: any) {
        toast(t('load_failed_colon', { message: err?.message ?? err }))
      } finally {
        setRoamBusy(false)
      }
    },
    [t]
  )

  const handleLongPressChip = useCallback(
    (id: FeedSource, label: string) => {
      invalidate(id)
      if (id !== source) setSource(id)
      setRefreshRequest({ source: id, loginMark: currentLoginMark(id) })
      toast(t('home_refreshing_recommend', { label }))
    },
    [setSource, source, t]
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

  const playCardSongs = useCallback(
    async (card: FeatureCard) => {
      if (card.action === 'heartbeat') {
        handleStartHeartbeat()
        return
      }
      if (card.stream) {
        void startRecommendStream(card.stream, card.label, card.songs, card.streamContext).catch(
          (e: any) => {
            toast(t('play_failed_detail', { message: e?.message ?? e }))
          }
        )
        return
      }
      if (!card.songs.length || playingRef.current) return
      playingRef.current = true
      try {
        await setTempList(homeCardListId(feed.source, card.id), card.songs)
        clearPlayedList()
        setActiveList(LIST_IDS.TEMP)
        void playList(LIST_IDS.TEMP, 0)
      } catch (e: any) {
        toast(t('play_failed_detail', { message: e?.message ?? e }))
      } finally {
        playingRef.current = false
      }
    },
    [feed.source, handleStartHeartbeat, t]
  )

  const handleQQDaily = useCallback(
    async (
      card: FeatureCard,
      play: boolean,
      scrollInfo: LX.Music.MusicInfoOnline | null = null
    ) => {
      if (!getQQDailyCandidatesSnapshot()?.playlistIds.length) return
      const request = ++qqDailyRequestRef.current
      const initial = activeHomeRef.current
      const day = getRecommendationDayKey()
      const listId = homeCardListId('tx', card.id)
      const isCurrent = () =>
        request === qqDailyRequestRef.current &&
        activeHomeRef.current.source === 'tx' &&
        activeHomeRef.current.loginMark === initial.loginMark &&
        currentLoginMark('tx') === initial.loginMark &&
        getRecommendationDayKey() === day
      if (!play) openCardDetail(listId, { title: card.label, subtitle: '', songs: [] }, scrollInfo)
      try {
        const { songs } = await getDailyRecommendation('tx')
        if (!isCurrent()) return
        if (!songs.length) {
          toast(t('no_content_available'))
          return
        }
        if (play) {
          await playCardSongs({ ...card, songs })
          return
        }
        const next = {
          title: card.label,
          subtitle: t('home_card_subtitle', { num: songs.length }),
          songs,
          cover: songs.find((song) => song.meta?.picUrl)?.meta.picUrl ?? undefined,
        }
        const slot = songlistState.listDetailInfo
        if (slot.id === listId) {
          slot.total = songs.length
          slot.list = songs
        }
        setDetail((prev) => (prev?.id === listId ? { id: listId, ...next } : prev))
      } catch (error: any) {
        if (isCurrent()) toast(t('load_failed_colon', { message: error?.message ?? error }))
      }
    },
    [openCardDetail, playCardSongs, t]
  )

  const openPersonalDailyDetail = useCallback(
    (
      id: string,
      meta: {
        title: string
        subtitle: string
        songs: PersonalDailyMusicInfo[]
        cover: string
      },
      scrollInfo: PersonalDailyMusicInfo | null = null
    ) => {
      openCardDetail(
        id,
        {
          title: meta.title,
          subtitle: meta.subtitle,
          songs: meta.songs as unknown as OnlineSong[],
          cover: meta.cover,
        },
        scrollInfo as unknown as LX.Music.MusicInfoOnline
      )
    },
    [openCardDetail]
  )

  const playPersonalDaily = useCallback(
    async (songs: PersonalDailyMusicInfo[], startIndex: number, _section: string) => {
      if (playingRef.current || !songs.length) return
      playingRef.current = true
      try {
        await setTempList(PERSONAL_DAILY_LIST_ID, songs as unknown as OnlineSong[])
        clearPlayedList()
        setActiveList(LIST_IDS.TEMP)
        void playList(LIST_IDS.TEMP, startIndex)
      } catch (e: any) {
        toast(t('play_failed_detail', { message: e?.message ?? e }))
      } finally {
        playingRef.current = false
      }
    },
    [t]
  )

  const registerPersonalDailyLocator = useCallback(
    (id: string, activate: (song: PersonalDailyMusicInfo) => void) =>
      registerListLocator(id, {
        navId: 'nav_love' as const,
        isActive: () => getActiveNavId() === 'nav_love',
        activate: (mi) => {
          activate(mi as unknown as PersonalDailyMusicInfo)
          return true
        },
        scroll: () => {},
      }),
    []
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

  const [{ enabled: personalDailyEnabled, revision: personalDailyRevision }, setPersonalDaily] =
    useState({ enabled: false, revision: 0 })
  useEffect(() => {
    let active = true
    let changed = false
    const unsubscribe = subscribePersonalDailyEnabled((enabled) => {
      changed = true
      if (active) setPersonalDaily((current) => ({ enabled, revision: current.revision + 1 }))
    })
    void isPersonalDailyEnabled().then((enabled) => {
      if (active && !changed) setPersonalDaily((current) => ({ ...current, enabled }))
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const sections = useMemo<Section[]>(() => {
    const list: Section[] = []
    const failed = (block: FeedBlock) => !showSkeleton && feed.failures?.[block] === true
    const blockError = (block: FeedBlock) => list.push({ key: 'blockError', block })
    if (personalDailyEnabled) list.push({ key: 'personalDaily' })
    if (feed.source === 'wy') list.push({ key: 'recBar' })
    if (RICH_SOURCES.includes(feed.source)) {
      if (feed.featureCards.length) list.push({ key: 'feature', cards: feed.featureCards })
      else if (showSkeleton) list.push({ key: 'skeleton', kind: 'feature' })
      else if (failed('feature')) blockError('feature')
    }
    if (feed.playlists.length) list.push({ key: 'playlists', items: feed.playlists })
    else if (showSkeleton) list.push({ key: 'skeleton', kind: 'square' })
    else if (failed('playlists')) blockError('playlists')
    if (feed.boards.length) list.push({ key: 'boards', items: feed.boards })
    else if (failed('boards')) blockError('boards')
    if (feed.source !== 'tx') {
      if (feed.newSongs.length)
        list.push({ key: 'newSongs', songs: feed.newSongs, skeleton: false })
      else if (showSkeleton) list.push({ key: 'newSongs', songs: [], skeleton: true })
      else if (failed('newSongs')) blockError('newSongs')
    }
    if (feed.homeRecommendSongs.length)
      list.push({ key: 'homeRecommend', songs: feed.homeRecommendSongs, skeleton: false })
    else if (showSkeleton && feed.source === 'tx')
      list.push({ key: 'homeRecommend', songs: [], skeleton: true })
    // A failed recommend stream only hides this block: retrying in place never
    // recovered it and the error row sat in the middle of the feed.
    if (feed.newAlbums.length)
      list.push({ key: 'newAlbums', items: feed.newAlbums, skeleton: false })
    else if (showSkeleton && feed.source === 'wy')
      list.push({ key: 'newAlbums', items: [], skeleton: true })
    else if (failed('newAlbums')) blockError('newAlbums')
    if (feed.kugouRecommendSongs.length)
      list.push({ key: 'kugouRecommend', songs: feed.kugouRecommendSongs, skeleton: false })
    else if (showSkeleton && feed.source === 'kg')
      list.push({ key: 'kugouRecommend', songs: [], skeleton: true })
    else if (failed('kugouRecommend')) blockError('kugouRecommend')
    if (feed.artists.length) list.push({ key: 'artists', items: feed.artists })
    else if (failed('artists')) blockError('artists')
    if (feed.mvs.length) list.push({ key: 'mvs', items: feed.mvs, skeleton: false })
    else if (showSkeleton && feed.source === 'wy')
      list.push({ key: 'mvs', items: [], skeleton: true })
    else if (failed('mvs')) blockError('mvs')
    return list
  }, [feed, showSkeleton, personalDailyEnabled])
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
      if (card.qqDaily) {
        targets.set(
          homeCardListId('tx', card.id),
          (musicInfo) => void handleQQDaily(card, false, musicInfo as LX.Music.MusicInfoOnline)
        )
      } else if (card.playlist) {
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
  }, [
    feed,
    sections,
    handleQQDaily,
    openBoard,
    openCardDetail,
    openPlaylistTarget,
    scrollToSection,
    t,
  ])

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
      const isDaily = card.label === DAILY_CARD_LABEL
      const openCard = () => {
        if (card.playlist) {
          openPlaylistTarget(card.playlist)
          return
        }
        openCardDetail(homeCardListId(feed.source, card.id), {
          title: card.label,
          subtitle: t('home_card_subtitle', { num: card.songs.length }),
          songs: card.songs,
          cover: card.cover,
        })
      }
      const onCardPress = () => {
        if (card.qqDaily) {
          void handleQQDaily(card, false)
          return
        }
        if (isDaily) {
          openCard()
          return
        }
        if (card.action === 'heartbeat') {
          handleStartHeartbeat()
          return
        }
        if (card.stream) {
          void startRecommendStream(card.stream, card.label, card.songs, card.streamContext).catch(
            (e: any) => {
              toast(t('play_failed_detail', { message: e?.message ?? e }))
            }
          )
          return
        }
        openCard()
      }
      const onPlayPress = () =>
        void (card.qqDaily ? handleQQDaily(card, true) : playCardSongs(card))
      const iconName = card.playlist ? 'chevron-right' : 'play'
      const roamLabel =
        card.stream === 'wyRoam'
          ? roamLabelOf({
              mode: card.streamContext?.mode ?? 'DEFAULT',
              submode: card.streamContext?.scene ?? '',
            })
          : ''
      const styleLabel = stylizedLabelOf(stylizedSelection)
      const dailyPillLabel =
        card.id === DAILY_CARD_ID
          ? stylizedActive
            ? `${styleLabel || t('home_wy_stylized_rec')} ▾`
            : `${t('home_wy_style_short')} ▾`
          : ''
      if (wide) {
        return (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={onCardPress}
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
            {isDaily ? (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={onPlayPress}
                style={[S.widePlayBtn, { backgroundColor: '#fff' }]}
              >
                <Icon name={iconName} size={24} color={card.background} />
              </TouchableOpacity>
            ) : (
              <View style={[S.widePlayBtn, { backgroundColor: '#fff' }]}>
                <Icon name={iconName} size={24} color={card.background} />
              </View>
            )}
          </TouchableOpacity>
        )
      }
      return (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onCardPress}
          style={[
            S.featureCard,
            { width: PX.rowTallW, height: PX.rowTallH, borderRadius: RADIUS.playlistCard },
          ]}
        >
          <View style={[StyleSheet.absoluteFill, { backgroundColor: card.background }]} />
          {card.action === 'heartbeat' ? (
            <View style={S.actionHeart}>
              <Icon name="love-filled" size={46} color="rgba(255,255,255,0.92)" />
            </View>
          ) : (
            <View style={S.featureCover}>
              <Cover
                url={card.cover}
                w={PX.rowTallW}
                h={PX.rowTallH}
                radius={RADIUS.playlistCard}
              />
            </View>
          )}
          <View style={S.featureLabelBg}>
            <Text size={13} color="#fff" numberOfLines={1}>
              {card.label}
            </Text>
          </View>
          {card.stream === 'wyRoam' ? (
            <TouchableOpacity
              activeOpacity={0.7}
              disabled={roamBusy}
              onPress={handleOpenRoam}
              style={S.cardPill}
            >
              <Text size={10} color="#fff" numberOfLines={1}>
                {roamBusy ? '···' : `${roamLabel} ▾`}
              </Text>
            </TouchableOpacity>
          ) : card.id === DAILY_CARD_ID ? (
            <TouchableOpacity
              activeOpacity={0.7}
              disabled={recBusy}
              onPress={handleOpenStylized}
              style={S.cardPill}
            >
              <Text size={10} color="#fff" numberOfLines={1}>
                {recBusy ? '···' : dailyPillLabel}
              </Text>
            </TouchableOpacity>
          ) : null}
          <View style={S.featureBottom}>
            <View style={S.featureBottomText}>
              <Text size={13} color="#fff" numberOfLines={1}>
                {card.action === 'heartbeat' ? t('home_heartbeat_sub') : (first?.name ?? '')}
              </Text>
              <Text size={11} color="rgba(255,255,255,0.8)" numberOfLines={1}>
                {card.action === 'heartbeat' ? '' : (first?.singer ?? '')}
              </Text>
            </View>
            {isDaily ? (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={onPlayPress}
                style={[S.featurePlayBtn, { backgroundColor: '#fff' }]}
              >
                <Icon name={iconName} size={18} color={card.background} />
              </TouchableOpacity>
            ) : (
              <View style={[S.featurePlayBtn, { backgroundColor: '#fff' }]}>
                <Icon name={iconName} size={18} color={card.background} />
              </View>
            )}
          </View>
        </TouchableOpacity>
      )
    },
    [
      feed.source,
      handleOpenRoam,
      handleOpenStylized,
      handleQQDaily,
      handleStartHeartbeat,
      openCardDetail,
      openPlaylistTarget,
      playCardSongs,
      recBusy,
      roamBusy,
      stylizedActive,
      stylizedSelection,
      t,
    ]
  )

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

  const renderBoard = useCallback(
    ({ item: b }: { item: BoardCard }) => (
      <GridCard name={b.name} cover={b.cover} width={PX.square} onPress={() => void openBoard(b)} />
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

  const renderRecBar = useCallback(
    () => (
      <View style={[S.recBar, S.sectionHeader]}>
        <Text size={FONT.sectionTitle} color={theme['c-primary-font']} numberOfLines={1}>
          {t('my_page_card_daily')}
        </Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          activeOpacity={0.7}
          disabled={recBusy}
          onPress={stylizedActive ? handleBackToDefault : () => void handleRefreshDaily()}
          style={[S.recPill, { borderColor: surface.border }]}
        >
          <Text size={11} color={theme['c-font-label']}>
            {stylizedActive
              ? t('home_wy_default_rec')
              : recBusy
                ? t('home_wy_refreshing')
                : t('home_wy_refresh')}
          </Text>
        </TouchableOpacity>
      </View>
    ),
    [handleBackToDefault, handleRefreshDaily, recBusy, stylizedActive, surface.border, t, theme]
  )

  const renderSection: ListRenderItem<Section> = useCallback(
    ({ item }) => {
      const content = (() => {
        switch (item.key) {
          case 'recBar':
            return renderRecBar()
          case 'personalDaily':
            return (
              <PersonalDailySection
                key={personalDailyRevision}
                listId={PERSONAL_DAILY_LIST_ID}
                onOpenDetail={openPersonalDailyDetail}
                onPlay={playPersonalDaily}
                onRegisterLocator={registerPersonalDailyLocator}
              />
            )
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
          case 'blockError':
            return (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleRetryLoad}
                style={[S.sectionHeader, S.errorRow]}
              >
                <Text size={FONT.cardSubtitle + 1} color={theme['c-font-label']}>
                  {t('list_error')}
                </Text>
              </TouchableOpacity>
            )
          default:
            return null
        }
      })()

      return content
    },
    [
      feed.source,
      handleRetryLoad,
      onOpenBoards,
      openPersonalDailyDetail,
      personalDailyRevision,
      playPersonalDaily,
      registerPersonalDailyLocator,
      renderAlbum,
      renderArtistColumn,
      renderBoard,
      renderFeatureCard,
      renderMv,
      renderPlaylist,
      renderRecBar,
      renderSkeletonRow,
      renderSongFeature,
      renderSongSmall,
      rowRefOf,
      t,
      theme,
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

        {loadFailed && !hasContent(feed) ? (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={handleRetryLoad}
            style={[S.sectionHeader, S.errorRow]}
          >
            <Text size={FONT.cardSubtitle + 1} color={theme['c-font-label']}>
              {t('list_error')}
            </Text>
          </TouchableOpacity>
        ) : null}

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
        <SlideInFromRight onClosed={() => setOpenPlaylist(null)}>
          {(close) => (
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-main-background'] }]}
            >
              <SonglistDetail
                info={openPlaylist}
                onBack={close}
                initialScrollToInfo={playlistScrollInfo}
                /*
                  Home recommended playlist: the collect button stays, but it
                  collects into the platform account (showSubscribe) rather than
                  into the local "my lists". 2026-11-05 user: removing it lost
                  the feature, put it back.
                */
                showSubscribe
              />
            </View>
          )}
        </SlideInFromRight>
      ) : null}
      {boardDetail ? (
        <SlideInFromRight onClosed={() => setBoardDetail(null)}>
          {(close) => (
            <BoardDetail
              source={feed.source}
              id={boardDetail.id}
              name={boardDetail.name}
              cover={boardDetail.cover}
              initialScrollToInfo={boardScrollInfo}
              /* Home board card: play-all only, same as above */
              hideCollect
              onBack={close}
            />
          )}
        </SlideInFromRight>
      ) : null}
      {detail ? (
        <SlideInFromRight
          onClosed={() => {
            qqDailyRequestRef.current += 1
            setDetail(null)
          }}
        >
          {(close) => (
            <SonglistDetail
              info={cardDetailInfo}
              onBack={close}
              initialScrollToInfo={detailScrollInfo}
              /* Home single-song card: play-all only, no collect (user 2026-11-05) */
              hideCollect
              useLocalData
              localMusics={detail.songs as unknown as LX.Music.MusicInfoOnline[]}
            />
          )}
        </SlideInFromRight>
      ) : null}
      <StylizedRecModal
        visible={stylizedVisible}
        onClose={() => setStylizedVisible(false)}
        onConfirm={handleConfirmStylized}
      />
      <RoamModal
        visible={roamVisible}
        value={roamSelection}
        onClose={() => setRoamVisible(false)}
        onConfirm={(selection) => void handleConfirmRoam(selection)}
      />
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
