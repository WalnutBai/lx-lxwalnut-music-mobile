import { useCallback, useMemo } from 'react'
import { FlatList, RefreshControl, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'

import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useLayout } from '@/utils/hooks'
import { scaleSizeW, getPageScale } from '@/utils/pixelRatio'
import LocalGridCard from '../components/LocalGridCard'
import LocalCover from '../components/LocalCover'
import type { LocalAlbumSortType } from '../config'
import type { LocalAlbum, LocalSong } from '../types'
import { useHorizontalMode, useWindowSize } from '@/utils/hooks'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'

const MIN_WIDTH = scaleSizeW(110)
const GAP = scaleSizeW(20)

type ViewMode = 'grid' | 'list'

export default ({
  songs,
  viewMode,
  sortOrder,
  sortType,
  searchKeyword,
  refreshing,
  onRefresh,
  onViewModeChange,
}: {
  songs: LocalSong[]
  viewMode: ViewMode
  sortOrder: 'asc' | 'desc'
  sortType: LocalAlbumSortType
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

  const albums = useMemo(() => {
    const map = new Map<string, LocalAlbum>()
    for (const s of songs) {
      let album = map.get(s.albumKey)
      if (!album) {
        album = {
          key: s.albumKey,
          name: s.album,
          artist: s.singer,
          songCount: 0,
          picUrl: s.picUrl,
          path: s.path,
          duration: 0,
          ctime: 0,
        }
        map.set(s.albumKey, album)
      }
      album.songCount++
      album.duration = (album.duration ?? 0) + (s.duration || 0)
      album.ctime = Math.max(album.ctime ?? 0, s.ctime || 0)
      if (!album.picUrl && s.picUrl) album.picUrl = s.picUrl
      if (!album.path && s.path) album.path = s.path
    }
    const list = [...map.values()]
    list.sort((a, b) => {
      if (sortType === 'artist') {
        return a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name)
      }
      if (sortType === 'duration') {
        return (a.duration ?? 0) - (b.duration ?? 0) || a.name.localeCompare(b.name)
      }
      if (sortType === 'time') {
        return (a.ctime ?? 0) - (b.ctime ?? 0) || a.name.localeCompare(b.name)
      }
      return a.name.localeCompare(b.name)
    })
    if (sortOrder === 'desc') list.reverse()
    return list
  }, [songs, sortOrder, sortType])

  const filteredAlbums = useMemo(() => {
    if (!searchKeyword) return albums
    const kw = searchKeyword.toLowerCase()
    return albums.filter((a) =>
      [a.name, a.artist].some((v) => (v || '').toLowerCase().includes(kw))
    )
  }, [albums, searchKeyword])

  const handleOpen = useCallback((album: LocalAlbum) => {
    const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (!componentId) return
    void navigations.pushAlbumDetailScreen(componentId, {
      id: album.key,
      mid: album.key,
      albumKey: album.key,
      name: album.name,
      author: album.artist,
      source: 'local',
      picUrl: album.picUrl || '',
      img: album.picUrl || '',
      artists: album.artist
        ? [{ id: album.artist, mid: album.artist, name: album.artist, picUrl: album.picUrl || '' }]
        : [],
      size: album.songCount,
      publishTime: '',
    })
  }, [])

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
    if (width === 0) return filteredAlbums
    const list = [...filteredAlbums]
    let whiteItemNum = list.length % rowInfo.num
    if (whiteItemNum > 0) whiteItemNum = rowInfo.num - whiteItemNum
    for (let i = 0; i < whiteItemNum; i++) {
      list.push({ key: `white__${i}`, name: '', artist: '', songCount: 0, picUrl: '' })
    }
    return list
  }, [filteredAlbums, rowInfo, width])

  const renderListItem = useCallback(
    ({ item }: { item: LocalAlbum }) => (
      <TouchableOpacity
        activeOpacity={0.5}
        style={{
          ...styles.row,
          width: isHorizontalMode ? '50%' : '100%',
          paddingVertical: pageScale > 1 ? Math.round(9 * pageScale) : styles.row.paddingVertical,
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
          <Text numberOfLines={1}>{item.name || t('local_music_unknown_album')}</Text>
          <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
            {item.artist || t('local_music_unknown_artist')}
          </Text>
        </View>
        <Text size={12} color={theme['c-font-label']}>
          {t('local_music_song_count', { count: item.songCount })}
        </Text>
      </TouchableOpacity>
    ),
    [theme, t, handleOpen, isHorizontalMode, pageScale]
  )

  const renderGridItem = useCallback(
    ({ item }: { item: LocalAlbum }) => {
      if (item.key.startsWith('white__')) {
        return <View style={{ width: rowInfo.width }} />
      }
      return (
        <LocalGridCard
          uri={item.picUrl}
          path={item.path}
          name={item.name || t('local_music_unknown_album')}
          subText={t('local_music_song_count', { count: item.songCount })}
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
          {searchKeyword ? t('local_music_search_empty') : t('local_music_empty_albums')}
        </Text>
      </View>
    ),
    [theme, t, searchKeyword]
  )

  return (
    <View style={{ flex: 1 }} onLayout={onLayout}>
      {viewMode === 'grid' && width > 0 ? (
        <FlatList
          key={`grid_${rowInfo.num}`}
          scrollEventThrottle={16}
          data={gridList}
          keyExtractor={(item) => item.key}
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
          key={`album_list_${listColumnCount}`}
          scrollEventThrottle={16}
          data={filteredAlbums}
          keyExtractor={(album) => album.key}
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
  )
}

const styles = StyleSheet.create({
  row: {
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
