import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import PagerView, { type PagerViewOnPageSelectedEvent } from 'react-native-pager-view'
import DetailTopBar from '@/components/DetailTopBar'
import PlayerBar from '@/components/player/PlayerBar'
import Aside from '@/screens/Home/Horizontal/Aside'
import { DetailPageShell } from '@/screens/SonglistDetail/DetailPageFrame'
import { pop } from '@/navigation'
import { useStatusbarHeight } from '@/store/common/hook'
import { useHorizontalMode } from '@/utils/hooks'
import useDetailPageBaseColor from '@/utils/hooks/useDetailPageBaseColor'
import { useSettingValue } from '@/store/setting/hook'
import { setComponentId, updateSetting } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import Header from './Header'
import AlbumList from './AlbumList'
import LocalSongsList from '@/screens/Home/Views/LocalMusic/components/LocalSongsList'
import { useLocalLibrary } from '@/screens/Home/Views/LocalMusic/store'
import { filterLocalSongs, playSongs } from '@/screens/Home/Views/LocalMusic/utils'
import { useLocalCover } from '@/screens/Home/Views/LocalMusic/components/useLocalCover'
import type { LocalSong } from '@/screens/Home/Views/LocalMusic/types'

interface LocalArtistAlbum {
  id: string
  mid: string
  name: string
  artist: { name: string }
  artistName: string
  picUrl: string
  path: string
  size: number
  source: 'local'
}

interface Props {
  componentId: string
  artistInfo: {
    id: string
    mid?: string
    name: string
    picUrl?: string
    source?: string
  }
}

const filterAlbums = (albums: LocalArtistAlbum[], keyword: string, fuzzy = false) => {
  const kw = keyword.trim().toLowerCase()
  if (!kw) return albums
  if (!fuzzy) return albums.filter((album) => album.name.toLowerCase().includes(kw))
  const regex = new RegExp(
    kw
      .split('')
      .map((c) => c.replace(/[.*+?^${}()|[\]\\]/, '\\$&'))
      .join('.*'),
    'i'
  )
  return albums.filter((album) => regex.test(album.name))
}

export default memo(({ componentId, artistInfo }: Props) => {
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const isLandscape = useHorizontalMode()
  const library = useLocalLibrary()
  const [activeTab, setActiveTab] = useState<'songs' | 'albums'>('songs')
  const [sort, setSort] = useState<'hot' | 'time'>('hot')
  const albumViewMode = useSettingValue('artistDetail.albumViewMode')
  const [showSongSearch, setShowSongSearch] = useState(false)
  const [songSearchText, setSongSearchText] = useState('')
  const [songFuzzy, setSongFuzzy] = useState(true)
  const [showAlbumSearch, setShowAlbumSearch] = useState(false)
  const [albumSearchText, setAlbumSearchText] = useState('')
  const [albumFuzzy, setAlbumFuzzy] = useState(true)
  const pagerViewRef = useRef<PagerView>(null)

  useEffect(() => {
    setComponentId(COMPONENT_IDS.ARTIST_DETAIL, componentId)
  }, [componentId])

  const songsAll = useMemo<LocalSong[]>(() => {
    const all = library?.songs ?? []
    return all.filter((song) => song.singer === artistInfo.name)
  }, [library, artistInfo.name])

  const sortedSongs = useMemo<LocalSong[]>(() => {
    const list = [...songsAll]
    if (sort === 'time') list.sort((a, b) => b.ctime - a.ctime)
    return list
  }, [songsAll, sort])

  const albumsAll = useMemo<LocalArtistAlbum[]>(() => {
    const map = new Map<string, LocalArtistAlbum>()
    for (const song of songsAll) {
      let album = map.get(song.albumKey)
      if (!album) {
        album = {
          id: song.albumKey,
          mid: song.albumKey,
          name: song.album || t('local_music_unknown_album'),
          artist: { name: artistInfo.name },
          artistName: artistInfo.name,
          picUrl: song.picUrl,
          path: song.path,
          size: 0,
          source: 'local',
        }
        map.set(song.albumKey, album)
      }
      album.size++
      if (!album.picUrl && song.picUrl) album.picUrl = song.picUrl
      if (!album.path && song.path) album.path = song.path
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [songsAll, artistInfo.name, t])

  const { pic: localPic } = useLocalCover(songsAll[0]?.path, songsAll[0]?.picUrl)
  const artistPic = localPic || songsAll[0]?.picUrl || artistInfo.picUrl || ''
  const pageBaseColor = useDetailPageBaseColor(artistPic)

  const artist = useMemo(
    () => ({
      name: artistInfo.name,
      picUrl: artistPic,
      songNum: songsAll.length,
      albumSize: albumsAll.length,
      briefDesc: '',
    }),
    [artistInfo.name, artistPic, songsAll.length, albumsAll.length]
  )

  const displayedSongs = useMemo(
    () => filterLocalSongs(sortedSongs, songSearchText, songFuzzy),
    [sortedSongs, songSearchText, songFuzzy]
  )

  const displayedAlbums = useMemo(
    () => filterAlbums(albumsAll, albumSearchText, albumFuzzy),
    [albumsAll, albumSearchText, albumFuzzy]
  )

  const handleAlbumViewModeChange = useCallback((mode: 'grid' | 'list') => {
    updateSetting({ 'artistDetail.albumViewMode': mode })
  }, [])

  const handlePlayAll = useCallback(() => {
    const list = displayedSongs.length ? displayedSongs : sortedSongs
    if (!list.length) return
    void playSongs(list, 0)
  }, [displayedSongs, sortedSongs])

  const handleSongSearchChanged = useCallback((text: string) => {
    setSongSearchText(text)
  }, [])
  const handleAlbumSearchChanged = useCallback((text: string) => {
    setAlbumSearchText(text)
  }, [])

  const handleToggleSongSearch = useCallback(() => {
    setShowSongSearch((prev) => {
      if (prev) {
        setSongSearchText('')
        setSongFuzzy(true)
      }
      return !prev
    })
  }, [])
  const handleToggleAlbumSearch = useCallback(() => {
    setShowAlbumSearch((prev) => {
      if (prev) {
        setAlbumSearchText('')
        setAlbumFuzzy(true)
      }
      return !prev
    })
  }, [])

  const handleToggleSongSearchMode = useCallback(() => {
    setSongFuzzy((prev) => {
      toast(prev ? '精确搜索' : '模糊搜索')
      return !prev
    })
  }, [])
  const handleToggleAlbumSearchMode = useCallback(() => {
    setAlbumFuzzy((prev) => {
      toast(prev ? '精确搜索' : '模糊搜索')
      return !prev
    })
  }, [])

  const handleLoadMore = useCallback(() => {}, [])

  useEffect(() => {
    pagerViewRef.current?.setPage(activeTab === 'songs' ? 0 : 1)
  }, [activeTab])

  const onPageSelected = useCallback(
    (event: PagerViewOnPageSelectedEvent) => {
      const next = event.nativeEvent.position === 0 ? 'songs' : 'albums'
      if (next !== activeTab) setActiveTab(next)
    },
    [activeTab]
  )

  const buildHeader = useCallback(
    (page: 'songs' | 'albums') => {
      const isSongs = page === 'songs'
      return (
        <Header
          artist={artist}
          componentId={componentId}
          activeTab={page}
          source="local"
          songs={{ list: displayedSongs, sort }}
          albumViewMode={albumViewMode}
          onTabChange={setActiveTab}
          onSortChange={setSort}
          onAlbumViewModeChange={handleAlbumViewModeChange}
          onPlayAll={handlePlayAll}
          onToggleSearch={isSongs ? handleToggleSongSearch : handleToggleAlbumSearch}
          onSearchTextChanged={isSongs ? handleSongSearchChanged : handleAlbumSearchChanged}
          onToggleSearchMode={isSongs ? handleToggleSongSearchMode : handleToggleAlbumSearchMode}
          showSearchBar={isSongs ? showSongSearch : showAlbumSearch}
          searchText={isSongs ? songSearchText : albumSearchText}
          isFuzzySearch={isSongs ? songFuzzy : albumFuzzy}
        />
      )
    },
    [
      artist,
      componentId,
      displayedSongs,
      sort,
      albumViewMode,
      handleAlbumViewModeChange,
      handlePlayAll,
      handleToggleSongSearch,
      handleToggleAlbumSearch,
      handleSongSearchChanged,
      handleAlbumSearchChanged,
      handleToggleSongSearchMode,
      handleToggleAlbumSearchMode,
      showSongSearch,
      showAlbumSearch,
      songSearchText,
      albumSearchText,
      songFuzzy,
      albumFuzzy,
    ]
  )

  const songsHeader = useMemo(() => buildHeader('songs'), [buildHeader])
  const albumsHeader = useMemo(() => buildHeader('albums'), [buildHeader])

  return (
    <DetailPageShell
      pageBaseColor={pageBaseColor}
      heroPic={artistPic}
      statusBarHeight={statusBarHeight}
      onBack={() => void pop(componentId)}
      asideSlot={isLandscape ? <Aside onNavigate={() => void pop(componentId)} /> : null}
    >
      <View style={{ flex: 1 }}>
        <DetailTopBar
          statusBarHeight={statusBarHeight}
          onBack={() => void pop(componentId)}
          search={{
            placeholder: activeTab === 'albums' ? '搜索专辑名称' : '搜索歌手歌曲',
            value: activeTab === 'albums' ? albumSearchText : songSearchText,
            onChangeText:
              activeTab === 'albums' ? handleAlbumSearchChanged : handleSongSearchChanged,
          }}
        />
        <PagerView
          ref={pagerViewRef}
          style={{ flex: 1 }}
          initialPage={0}
          onPageSelected={onPageSelected}
        >
          <View key="1" style={{ flex: 1 }}>
            <LocalSongsList
              songs={displayedSongs}
              ListHeaderComponent={songsHeader}
              extraData={displayedSongs.length}
            />
          </View>
          <View key="2" style={{ flex: 1 }}>
            <AlbumList
              componentId={componentId}
              albums={displayedAlbums}
              loading={false}
              hasMore={false}
              onLoadMore={handleLoadMore}
              onRefresh={handleLoadMore}
              viewMode={albumViewMode}
              ListHeaderComponent={albumsHeader}
            />
          </View>
        </PagerView>
      </View>
      <PlayerBar componentId={componentId} isHome={isLandscape} />
    </DetailPageShell>
  )
})
