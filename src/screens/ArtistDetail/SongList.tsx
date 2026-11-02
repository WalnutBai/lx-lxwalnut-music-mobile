import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import { View } from 'react-native'
import OnlineList from '@/components/OnlineList'
import AlbumList from './AlbumList'
import Header from './Header'
import { playOnlineList } from '@/core/list'
import PagerView, { type PagerViewOnPageSelectedEvent } from 'react-native-pager-view'
import { type OnlineListType } from '@/components/OnlineList'
import { toast } from '@/utils/tools'
import { filterAlbumList, filterOnlineList } from '@/utils/listSearch'

interface SongListProps {
  componentId: string
  artist: any
  source?: string
  artistId: string
  songs: { list: any[]; hasMore: boolean; page: number; loading: boolean; sort: string }
  albums: { list: any[]; hasMore: boolean; page: number; loading: boolean }
  activeTab: 'songs' | 'albums'
  albumViewMode: 'grid' | 'list'
  playingId: string | null
  onTabChange: (tab: 'songs' | 'albums') => void
  onSortChange: (sort: 'hot' | 'time') => void
  onLoadMoreSongs: () => void
  onLoadMoreAlbums: () => void
  onRefresh: () => void
  onAlbumViewModeChange: (mode: 'grid' | 'list') => void
  onSongListUpdate: (list: LX.Music.MusicInfoOnline[]) => void
  isMultiSelectMode?: boolean
  selectMode?: 'single' | 'range'
  isSelectAll?: boolean
  onSwitchSelectMode?: (mode: 'single' | 'range') => void
  onSelectAll?: (isAll: boolean) => void
  onExitSelectMode?: () => void
  onBatchDownload?: () => void
  onMultiSelectModeChange?: (isMultiSelect: boolean) => void
}

interface SongListRef {
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void
  switchSelectMode: (mode: 'single' | 'range') => void
  selectAll: (isAll: boolean) => void
  exitMultiSelectMode: () => void
  batchDownload: () => void
}

const SongList = forwardRef<SongListRef, SongListProps>(
  (
    {
      componentId,
      artist,
      source,
      artistId,
      songs,
      albums,
      activeTab,
      onTabChange,
      onSortChange,
      onLoadMoreSongs,
      onLoadMoreAlbums,
      onRefresh,
      playingId,
      albumViewMode,
      onAlbumViewModeChange,
      onSongListUpdate,
      isMultiSelectMode: externalIsMultiSelectMode = false,
      selectMode: externalSelectMode = 'single',
      isSelectAll: externalIsSelectAll = false,
      onSwitchSelectMode,
      onSelectAll,
      onExitSelectMode,
      onBatchDownload,
      onMultiSelectModeChange,
    },
    ref
  ) => {
    const songListRef = useRef<OnlineListType>(null)
    const pagerViewRef = useRef<PagerView>(null)
    const [showSearchBar, setShowSearchBar] = useState(false)
    const [searchText, setSearchText] = useState('')
    const [isFuzzySearch, setIsFuzzySearch] = useState(true)
    const [showAlbumSearchBar, setShowAlbumSearchBar] = useState(false)
    const [albumSearchText, setAlbumSearchText] = useState('')
    const [albumIsFuzzySearch, setAlbumIsFuzzySearch] = useState(true)

    const displayedSongs = useMemo(
      () =>
        searchText.trim() ? filterOnlineList(songs.list, searchText, isFuzzySearch) : songs.list,
      [songs.list, searchText, isFuzzySearch]
    )

    const displayedAlbums = useMemo(
      () =>
        albumSearchText.trim()
          ? filterAlbumList(albums.list, albumSearchText, albumIsFuzzySearch)
          : albums.list,
      [albums.list, albumSearchText, albumIsFuzzySearch]
    )

    const handlePlayAll = useCallback(() => {
      const displayed = songListRef.current?.getList()
      const list = displayed?.length ? displayed : songs.list
      if (!list.length) return
      void playOnlineList(`artist_detail_${artistId}`, list, 0)
    }, [songs.list, artistId])

    const handlePlayAllFromAlbums = useCallback(() => {
      if (!songs.list.length) return
      void playOnlineList(`artist_detail_${artistId}`, songs.list, 0)
    }, [songs.list, artistId])

    const handleToggleSearch = useCallback(() => {
      setShowSearchBar((prev) => {
        if (prev) {
          setSearchText('')
          setIsFuzzySearch(true)
        } else {
          songListRef.current?.scrollToTop(false)
        }
        return !prev
      })
    }, [])

    const handleToggleSearchMode = useCallback(() => {
      setIsFuzzySearch((prev) => {
        toast(prev ? '精确搜索' : '模糊搜索')
        return !prev
      })
    }, [])

    const handleToggleAlbumSearch = useCallback(() => {
      setShowAlbumSearchBar((prev) => {
        if (prev) {
          setAlbumSearchText('')
          setAlbumIsFuzzySearch(true)
        }
        return !prev
      })
    }, [])

    const handleToggleAlbumSearchMode = useCallback(() => {
      setAlbumIsFuzzySearch((prev) => {
        toast(prev ? '精确搜索' : '模糊搜索')
        return !prev
      })
    }, [])

    const handleBatchOperate = useCallback(() => {
      songListRef.current?.enterMultiSelectMode()
    }, [])

    const buildHeader = useCallback(
      (page: 'songs' | 'albums') => {
        const isSongs = page === 'songs'
        return (
          <Header
            artist={artist}
            componentId={componentId}
            activeTab={page}
            source={source}
            songs={songs}
            albumViewMode={albumViewMode}
            onTabChange={onTabChange}
            onSortChange={onSortChange}
            onAlbumViewModeChange={onAlbumViewModeChange}
            onPlayAll={isSongs ? handlePlayAll : handlePlayAllFromAlbums}
            onBatchOperate={isSongs ? handleBatchOperate : undefined}
            onToggleSearch={isSongs ? handleToggleSearch : handleToggleAlbumSearch}
            onSearchTextChanged={isSongs ? setSearchText : setAlbumSearchText}
            onToggleSearchMode={isSongs ? handleToggleSearchMode : handleToggleAlbumSearchMode}
            showSearchBar={isSongs ? showSearchBar : showAlbumSearchBar}
            searchText={isSongs ? searchText : albumSearchText}
            isFuzzySearch={isSongs ? isFuzzySearch : albumIsFuzzySearch}
          />
        )
      },
      [
        artist,
        componentId,
        source,
        songs,
        albumViewMode,
        onTabChange,
        onSortChange,
        onAlbumViewModeChange,
        handlePlayAll,
        handlePlayAllFromAlbums,
        handleBatchOperate,
        handleToggleSearch,
        handleToggleAlbumSearch,
        handleToggleSearchMode,
        handleToggleAlbumSearchMode,
        showSearchBar,
        showAlbumSearchBar,
        searchText,
        albumSearchText,
        isFuzzySearch,
        albumIsFuzzySearch,
      ]
    )

    const songsHeader = useMemo(() => buildHeader('songs'), [buildHeader])
    const albumsHeader = useMemo(() => buildHeader('albums'), [buildHeader])

    const onPlayList = useCallback(
      (index: number) => {
        const displayed = songListRef.current?.getList()
        const list = displayed?.length ? displayed : songs.list
        if (!list.length) return
        void playOnlineList(`artist_detail_${artistId}`, list, index)
      },
      [songs.list, artistId]
    )

    useEffect(() => {
      const pageIndex = activeTab === 'songs' ? 0 : 1
      pagerViewRef.current?.setPage(pageIndex)
    }, [activeTab])

    const onPageSelected = useCallback(
      (event: PagerViewOnPageSelectedEvent) => {
        const newTab = event.nativeEvent.position === 0 ? 'songs' : 'albums'
        if (newTab !== activeTab) {
          onTabChange(newTab)
        }
      },
      [activeTab, onTabChange]
    )

    const handleMultiSelectModeChange = useCallback(
      (isMulti: boolean) => {
        onMultiSelectModeChange?.(isMulti)
      },
      [onMultiSelectModeChange]
    )

    const handleSwitchSelectMode = useCallback(
      (mode: 'single' | 'range') => {
        onSwitchSelectMode?.(mode)
        songListRef.current?.switchSelectMode(mode)
      },
      [onSwitchSelectMode]
    )

    const handleSelectAll = useCallback(
      (isAll: boolean) => {
        onSelectAll?.(isAll)
        songListRef.current?.selectAll(isAll)
      },
      [onSelectAll]
    )

    const handleExitSelectMode = useCallback(() => {
      onExitSelectMode?.()
      songListRef.current?.exitMultiSelectMode()
    }, [onExitSelectMode])

    const handleBatchDownload = useCallback(() => {
      onBatchDownload?.()
      songListRef.current?.batchDownload()
    }, [onBatchDownload])

    useImperativeHandle(ref, () => ({
      scrollToInfo: (info) => {
        songListRef.current?.scrollToInfo(info)
      },
      switchSelectMode: (mode) => {
        songListRef.current?.switchSelectMode(mode)
      },
      selectAll: (isAll) => {
        songListRef.current?.selectAll(isAll)
      },
      exitMultiSelectMode: () => {
        songListRef.current?.exitMultiSelectMode()
      },
      batchDownload: () => {
        songListRef.current?.batchDownload()
      },
    }))

    useEffect(() => {
      if (activeTab === 'songs') {
        if (songs.loading && songs.list.length === 0) {
          songListRef.current?.setStatus('loading')
        } else {
          songListRef.current?.setStatus(songs.hasMore ? 'idle' : 'end')
        }
        songListRef.current?.setList(displayedSongs, songs.page > 1, false)
      }
    }, [songs.list, displayedSongs, songs.loading, songs.hasMore, songs.page, activeTab])

    const handleListUpdate = useCallback(
      (newList: LX.Music.MusicInfoOnline[]) => {
        if (searchText.trim()) return
        onSongListUpdate(newList)
      },
      [onSongListUpdate, searchText]
    )

    return (
      <PagerView
        ref={pagerViewRef}
        style={{ flex: 1 }}
        initialPage={0}
        onPageSelected={onPageSelected}
      >
        <View key="1" style={{ flex: 1 }}>
          <OnlineList
            ref={songListRef}
            listId="search"
            forcePlayList={true}
            onPlayList={onPlayList}
            onRefresh={onRefresh}
            onLoadMore={onLoadMoreSongs}
            onListUpdate={handleListUpdate}
            playingId={playingId}
            ListHeaderComponent={songsHeader}
            onMultiSelectModeChange={handleMultiSelectModeChange}
            onSelectAllChange={onSelectAll}
            hideMultipleModeBar={true}
          />
        </View>
        <View key="2" style={{ flex: 1 }}>
          <AlbumList
            componentId={componentId}
            albums={displayedAlbums}
            loading={albums.loading}
            hasMore={albums.hasMore}
            onRefresh={onRefresh}
            viewMode={albumViewMode}
            onLoadMore={onLoadMoreAlbums}
            ListHeaderComponent={albumsHeader}
          />
        </View>
      </PagerView>
    )
  }
)

export default memo(SongList)
