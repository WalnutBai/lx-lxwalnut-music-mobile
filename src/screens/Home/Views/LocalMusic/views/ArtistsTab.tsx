// 歌手 Tab：按歌手标签分组
// 布局双模式（由顶部设置面板控制）：网格（album 图标，3 列基准小屏 2 列）/ 列表（menu 图标）
// 排序：按歌手名称（正序/倒序由设置面板控制）；搜索框常驻顶部 Tab 栏区域，本页按 searchKeyword 过滤
// 无封面时显示黑胶光碟占位
import { useCallback, useMemo, useRef, useState } from 'react'
import { FlatList, RefreshControl, StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useLayout } from '@/utils/hooks'
import { scaleSizeW } from '@/utils/pixelRatio'
import DetailSongList from './DetailSongList'
import LocalGridCard from '../components/LocalGridCard'
import LocalCover from '../components/LocalCover'
import type { LocalArtist, LocalSong } from '../types'

// 网格自适应参数（照搬歌单页面 Songlist/List）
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
  /** 视图模式（由顶部设置面板控制） */
  viewMode: ViewMode
  /** 正序/倒序（按歌手名称） */
  sortOrder: 'asc' | 'desc'
  /** 顶部常驻搜索框关键词 */
  searchKeyword: string
  /** 下拉刷新（更新软件自身下载目录） */
  refreshing: boolean
  onRefresh: () => void
  onViewModeChange: () => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  const { onLayout, width } = useLayout()
  const [activeArtist, setActiveArtist] = useState<LocalArtist | null>(null)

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
    // 按歌手名称排序（正序/倒序）
    list.sort((a, b) => a.name.localeCompare(b.name))
    if (sortOrder === 'desc') list.reverse()
    return list
  }, [songs, sortOrder])

  // 列表内本地检索：仅匹配当前歌手列表的 歌手名
  const filteredArtists = useMemo(() => {
    if (!searchKeyword) return artists
    const kw = searchKeyword.toLowerCase()
    return artists.filter((a) => (a.name || '').toLowerCase().includes(kw))
  }, [artists, searchKeyword])

  const artistSongs = useMemo(
    () => (activeArtist ? songs.filter((s) => s.singer === activeArtist.name) : []),
    [activeArtist, songs]
  )

  // 网格列数自适应：宽屏 3 列基准，小屏自动 2 列（歌单页面同款算法）
  const rowInfo = useMemo(() => {
    let w = width - GAP
    let n = width / (MIN_WIDTH + GAP)
    if (n > 10) n = 10
    const computedItemWidth = Math.floor(w / n)
    const num = Math.max(Math.floor(width / computedItemWidth), 2)
    return { num, width: (width - GAP) / num }
  }, [width])

  // 网格补白项（对齐歌单页面：最后一行不足时补透明项）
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

  const handleOpen = useCallback((artist: LocalArtist) => setActiveArtist(artist), [])

  const renderListItem = useCallback(
    ({ item }: { item: LocalArtist }) => (
      <TouchableOpacity
        activeOpacity={0.5}
        style={{ ...styles.row, borderBottomColor: theme['c-border-background'] }}
        onPress={() => handleOpen(item)}
      >
        <View style={styles.coverWrap}>
          {/* 无封面时 Image 组件内置「无封面」默认占位图标 */}
          <LocalCover uri={item.picUrl} path={item.path} size={52} />
        </View>
        <View style={styles.info}>
          <Text numberOfLines={1}>{item.name || t('local_music_unknown_artist')}</Text>
          <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
            {t('local_music_artist_albums', { count: item.albumCount })} · {t('local_music_artist_songs', { count: item.songCount })}
          </Text>
        </View>
        <Icon name="chevron-right" style={{ color: theme['c-350'] }} size={18} />
      </TouchableOpacity>
    ),
    [theme, t, handleOpen]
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
          onPress={() => handleOpen(item)}
        />
      )
    },
    [rowInfo, t, handleOpen]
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

  if (activeArtist) {
    return (
      <DetailSongList
        title={activeArtist.name || t('local_music_unknown_artist')}
        songs={artistSongs}
        onBack={() => setActiveArtist(null)}
      />
    )
  }

  return (
    <View style={{ flex: 1 }} onLayout={onLayout}>
      {/* 渲染分支：width===0（布局未测量）时不渲染任何列表内容——
          否则网格记忆模式下会先以列表渲染一瞬再切网格（useLayout 初始 width=0）。
          测量完成（onLayout）后直接以记忆的网格形态出现 */}
      {viewMode === 'grid' && width > 0 ? (
        <FlatList
          key={`grid_${rowInfo.num}`}
          data={gridList}
          keyExtractor={(item) => item.name}
          renderItem={renderGridItem}
          numColumns={rowInfo.num}
          columnWrapperStyle={{ justifyContent: 'space-evenly' }}
          maxToRenderPerBatch={4}
          windowSize={8}
          removeClippedSubviews={true}
          style={{ flex: 1 }}
          ListEmptyComponent={emptyComponent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        />
      ) : viewMode === 'list' ? (
        <FlatList
          data={filteredArtists}
          keyExtractor={(artist) => artist.name}
          renderItem={renderListItem}
          contentContainerStyle={{ paddingHorizontal: 12 }}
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
