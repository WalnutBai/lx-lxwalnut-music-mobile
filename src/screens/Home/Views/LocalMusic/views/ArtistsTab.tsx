import { useCallback, useMemo, useState } from 'react'
import { FlatList, RefreshControl, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useLayout } from '@/utils/hooks'
import { scaleSizeW, getPageScale } from '@/utils/pixelRatio'
import LocalGridCard from '../components/LocalGridCard'
import LocalCover from '../components/LocalCover'
import DetailSongList from './DetailSongList'
import type { LocalArtist, LocalSong } from '../types'
import { useHorizontalMode, useWindowSize } from '@/utils/hooks'

const MIN_WIDTH = scaleSizeW(110)
const GAP = scaleSizeW(20)

type ViewMode = 'grid' | 'list'

export default ({
  songs,
  viewMode,
  sortOrder,
  searchKeyword,
  refreshing,
  onRefresh,
  onViewModeChange,
}: {
  songs: LocalSong[]
  viewMode: ViewMode
  sortOrder: 'asc' | 'desc'
  searchKeyword: string
  refreshing: boolean
  onRefresh: () => void
  onViewModeChange: () => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  const { onLayout, width } = useLayout()
  const isHorizontalMode = useHorizontalMode()
  const listColumnCount = isHorizontalMode ? 2 : 1
  const { width: windowW } = useWindowSize()
  const pageScale = getPageScale(windowW)
  const bottomSafePadding = useBottomPlayerSafePadding()
  const [detail, setDetail] = useState<{ title: string; singer: string } | null>(null)

  const artists = useMemo(() => {
    const map = new Map<string, LocalArtist>()
    const albumKeys = new Map<string, Set<string>>()
    for (const s of songs) {
      let artist = map.get(s.singer)
      if (!artist) {
        artist = { name: s.singer, albumCount: 0, songCount: 0, picUrl: s.picUrl, path: s.path }
        map.set(s.singer, artist)
      }
      artist.songCount++
      if (!artist.picUrl && s.picUrl) artist.picUrl = s.picUrl
      if (!artist.path && s.path) artist.path = s.path
      if (!albumKeys.has(s.singer)) albumKeys.set(s.singer, new Set())
      albumKeys.get(s.singer)!.add(s.albumKey)
    }
    for (const [name, keys] of albumKeys) {
      const artist = map.get(name)
      if (artist) artist.albumCount = keys.size
    }
    const list = [...map.values()]
    list.sort((a, b) => a.name.localeCompare(b.name))
    if (sortOrder === 'desc') list.reverse()
    return list
  }, [songs, sortOrder])

  const filteredArtists = useMemo(() => {
    if (!searchKeyword) return artists
    const kw = searchKeyword.toLowerCase()
    return artists.filter((a) => (a.name || '').toLowerCase().includes(kw))
  }, [artists, searchKeyword])

  const handleOpen = useCallback((artist: LocalArtist) => {
    setDetail({ title: artist.name || '', singer: artist.name })
  }, [])

  const detailSongs = useMemo(
    () => (detail ? songs.filter((s) => s.singer === detail.singer) : []),
    [detail, songs]
  )

  const rowInfo = useMemo(() => {
    if (isHorizontalMode) return { num: 2, width: (width - GAP) / 2 }
    let w = width - GAP
    let n = width / (MIN_WIDTH + GAP)
    if (n > 10) n = 10
    const computedItemWidth = Math.floor(w / n)
    const num = Math.max(Math.floor(width / computedItemWidth), 2)
    return { num, width: (width - GAP) / num }
  }, [isHorizontalMode, width])

  const gridList = useMemo(() => {
    if (width === 0) return filteredArtists
    const list = [...filteredArtists]
    let whiteItemNum = list.length % rowInfo.num
    if (whiteItemNum > 0) whiteItemNum = rowInfo.num - whiteItemNum
    for (let i = 0; i < whiteItemNum; i++) {
      list.push({ name: `white__${i}`, albumCount: 0, songCount: 0, picUrl: '' })
    }
    return list
  }, [filteredArtists, rowInfo, width])

  const renderListItem = useCallback(
    ({ item }: { item: LocalArtist }) => (
      <TouchableOpacity
        activeOpacity={0.5}
        style={{
          ...styles.row,
          width: isHorizontalMode ? '50%' : '100%',
          paddingVertical: pageScale > 1 ? Math.round(9 * pageScale) : styles.row.paddingVertical,
          borderBottomColor: theme['c-border-background'],
        }}
        onPress={() => handleOpen(item)}
      >
        <View style={{ ...styles.coverWrap, marginRight: 10 * pageScale }}>
          <LocalCover
            uri={item.picUrl}
            path={item.path}
            size={pageScale > 1 ? Math.round(52 * pageScale) : 52}
          />
        </View>
        <View style={styles.info}>
          <Text numberOfLines={1}>{item.name || t('local_music_unknown_artist')}</Text>
          <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
            {t('local_music_artist_albums', { count: item.albumCount })} ·{' '}
            {t('local_music_artist_songs', { count: item.songCount })}
          </Text>
        </View>
        <Icon name="chevron-right" style={{ color: theme['c-350'] }} size={18} />
      </TouchableOpacity>
    ),
    [theme, t, handleOpen, isHorizontalMode, pageScale]
  )

  const renderGridItem = useCallback(
    ({ item }: { item: LocalArtist }) => {
      if (item.name.startsWith('white__')) {
        return <View style={{ width: rowInfo.width }} />
      }
      return (
        <LocalGridCard
          uri={item.picUrl}
          path={item.path}
          name={item.name || t('local_music_unknown_artist')}
          subText={`${t('local_music_artist_albums', { count: item.albumCount })} · ${t('local_music_artist_songs', { count: item.songCount })}`}
          width={rowInfo.width}
          pageScale={pageScale}
          onPress={() => handleOpen(item)}
        />
      )
    },
    [rowInfo, t, handleOpen, pageScale]
  )

  const emptyComponent = useMemo(
    () => (
      <View style={{ alignItems: 'center', paddingTop: 60 }}>
        <Text color={theme['c-font-label']} size={14}>
          {searchKeyword ? t('local_music_search_empty') : t('local_music_empty_artists')}
        </Text>
      </View>
    ),
    [theme, t, searchKeyword]
  )

  return (
    <View style={{ flex: 1 }} onLayout={onLayout}>
      <View style={{ flex: 1, opacity: detail ? 0 : 1 }} pointerEvents={detail ? 'none' : 'auto'}>
        {viewMode === 'grid' && width > 0 ? (
          <FlatList
            key={`grid_${rowInfo.num}`}
            scrollEventThrottle={16}
            data={gridList}
            keyExtractor={(item) => item.name}
            renderItem={renderGridItem}
            numColumns={rowInfo.num}
            columnWrapperStyle={{ justifyContent: 'space-evenly' }}
            maxToRenderPerBatch={4}
            windowSize={8}
            removeClippedSubviews={false}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: bottomSafePadding }}
            ListEmptyComponent={emptyComponent}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          />
        ) : viewMode === 'list' ? (
          <FlatList
            key={`artist_list_${listColumnCount}`}
            scrollEventThrottle={16}
            data={filteredArtists}
            keyExtractor={(artist) => artist.name}
            renderItem={renderListItem}
            numColumns={listColumnCount}
            contentContainerStyle={{
              paddingHorizontal: 12,
              paddingBottom: bottomSafePadding,
            }}
            style={{ flex: 1 }}
            ListEmptyComponent={emptyComponent}
            extraData={searchKeyword}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          />
        ) : null}
      </View>
      {detail ? (
        <View style={StyleSheet.absoluteFill}>
          <DetailSongList
            title={detail.title}
            songs={detailSongs}
            onBack={() => setDetail(null)}
          />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
  },
  coverWrap: {
    marginRight: 10,
  },
  cover: {
    width: 52,
    height: 52,
    borderRadius: 4,
  },
  info: {
    flex: 1,
  },
})
