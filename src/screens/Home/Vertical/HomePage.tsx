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
import { useSetting } from '@/store/setting/hook'
import StatusBar from '@/components/common/StatusBar'
import HorizontalRow from '@/components/section/HorizontalRow'
import SectionHeader from '@/components/section/SectionHeader'
import PageTopBar from './PageTopBar'
import { CARD, FONT, PAGE, RADIUS } from '@/theme/sectionMetrics'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { useSurface, useTheme } from '@/store/theme/hook'
import { setTempList, setActiveList } from '@/core/list'
import { clearPlayedList } from '@/core/player/playedList'
import { playList } from '@/core/player/player'
import { LIST_IDS } from '@/config/constant'
import { pageTopBarHeight } from './topBar'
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

const DAILY_TEMP_LIST_ID = 'home_daily_recommend'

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
  chipsPill: { flexDirection: 'row', alignItems: 'center', borderRadius: 20, padding: 3 },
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
  const hydratedRef = useRef(false)
  const [openPlaylist, setOpenPlaylist] = useState<ListInfoItem | null>(null)
  const [boardDetail, setBoardDetail] = useState<{
    id: string
    name: string
    cover?: string
  } | null>(null)
  const [detail, setDetail] = useState<{
    title: string
    subtitle: string
    songs: OnlineSong[]
    cover?: string
  } | null>(null)
  const cardDetailId = `rec_card_${feed.source}`
  const openCardDetail = useCallback(
    (next: { title: string; subtitle: string; songs: OnlineSong[]; cover?: string }) => {
      const slot = songlistState.listDetailInfo
      slot.id = cardDetailId
      slot.source = feed.source
      slot.total = next.songs.length
      slot.list = next.songs as unknown as LX.Music.MusicInfoOnline[]
      setDetail(next)
    },
    [cardDetailId, feed.source]
  )
  const cardDetailInfo = useMemo<ListInfoItem>(
    () => ({
      id: cardDetailId,
      source: feed.source,
      name: detail?.title ?? '',
      author: detail?.subtitle.split('·')[0].trim() ?? '',
      img: detail?.cover,
    }),
    [detail, cardDetailId, feed.source]
  )
  const safeBottom = useBottomPlayerSafePadding()
  const setting = useSetting()
  const sources = useMemo(() => visibleFeedSources(), [setting])
  useEffect(() => {
    if (!sources.length) return
    if (!sources.some((s) => s.id === source)) setSource(sources[0].id)
  }, [sources, source])
  const playingRef = useRef(false)
  const showSkeleton = !hasContent(feed)

  useEffect(() => {
    let mounted = true
    void (async () => {
      if (!hydratedRef.current) {
        const first = cachedFeed(source) ?? (await loadForFirstFrame(source))
        if (mounted && first && first.source === source) {
          setFeed(first)
          if (!cachedFeed(source) && canReuseSnapshot(source, first)) markLoaded(source, first)
        }
        hydratedRef.current = true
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
        setFeed(data)
        saveFeed(data)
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
    hydratedRef.current = false
    handledTickRef.current = 0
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

  const playSongs = useCallback(async (songs: OnlineSong[], startIndex = 0) => {
    if (playingRef.current || !songs.length) return
    playingRef.current = true
    try {
      await setTempList(DAILY_TEMP_LIST_ID, songs)
      clearPlayedList()
      setActiveList(LIST_IDS.TEMP)
      void playList(LIST_IDS.TEMP, startIndex)
    } catch (e: any) {
      toast(t('play_failed_detail', { message: e?.message ?? e }))
    } finally {
      playingRef.current = false
    }
  }, [])

  const openBoard = useCallback((b: BoardCard) => {
    setBoardDetail({ id: `${feed.source}__${b.bangid}`, name: b.name, cover: b.cover })
  }, [feed.source])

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
        else
          openCardDetail({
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
          <Cover url={p.img} w={PX.square} h={PX.square} radius={RADIUS.boardCard} />
          {p.total ? (
            <View style={S.countBadge}>
              <Text size={10} color="#fff">
                {t('my_page_count_tracks', { num: p.total })}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          style={S.nameText}
          size={FONT.cardTitle}
          color={theme['c-primary-font']}
          numberOfLines={1}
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

  const renderSection: ListRenderItem<Section> = useCallback(
    ({ item }) => {
      switch (item.key) {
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
              <SectionHeader title={t('home_section_recommend')} style={S.sectionHeader} />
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
                  style={[
                    S.chip,
                    { backgroundColor: selected ? surface.elevated : 'transparent' },
                  ]}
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
            initialScrollToInfo={null}
          />
        </View>
      ) : null}
      {boardDetail ? (
        <BoardDetail
          source={feed.source}
          id={boardDetail.id}
          name={boardDetail.name}
          cover={boardDetail.cover}
          onBack={() => setBoardDetail(null)}
        />
      ) : null}
      {detail ? (
        <View style={[StyleSheet.absoluteFill, { zIndex: 2 }]}>
          <SonglistDetail
            info={cardDetailInfo}
            onBack={() => setDetail(null)}
            initialScrollToInfo={null}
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
