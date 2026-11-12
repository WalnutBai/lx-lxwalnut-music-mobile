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
import DetailTopBar from '@/components/DetailTopBar'
import { useStatusbarHeight } from '@/store/common/hook'
import { pop } from '@/navigation'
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
  /** 页面底色：顶部条整块实底要跟它一致 */
  pageBaseColor?: string
  albumViewMode: 'grid' | 'list'
  playingId: string | null
  onTabChange: (tab: 'songs' | 'albums') => void
  onSortChange: (sort: 'hot' | 'time') => void
  onLoadMoreSongs: () => void
  onLoadMoreAlbums: () => void
  onRefresh: () => void
  onAlbumViewModeChange: (mode: 'grid' | 'list') => void
  onSongListUpdate: (list: LX.Music.MusicInfoOnline[]) => void
}

interface SongListRef {
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void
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
      pageBaseColor,
      onTabChange,
      onSortChange,
      onLoadMoreSongs,
      onLoadMoreAlbums,
      onRefresh,
      playingId,
      albumViewMode,
      onAlbumViewModeChange,
      onSongListUpdate,
    },
    ref
  ) => {
    const songListRef = useRef<OnlineListType>(null)
    const pagerViewRef = useRef<PagerView>(null)
    const [showSearchBar, setShowSearchBar] = useState(false)
    const statusBarHeight = useStatusbarHeight()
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

    const handleSongsSearchTextChanged = useCallback((text: string) => {
      songListRef.current?.exitMultiSelectMode()
      setSearchText(text)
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
            onSearchTextChanged={isSongs ? handleSongsSearchTextChanged : setAlbumSearchText}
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

    useEffect(() => {
      songListRef.current?.exitMultiSelectMode()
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

    useImperativeHandle(ref, () => ({
      scrollToInfo: (info) => {
        songListRef.current?.scrollToInfo(info)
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
      <View style={{ flex: 1 }}>
        {/*
          ⚠️ 2026-11-12 用户要求「套用首页顶栏的代码」：顶部条参与布局（不悬浮），
          列表在它下面独立滚动。歌手页的返回键与搜索框都由这一条 `DetailTopBar` 渲染
          （外层 `DetailPageShell` 不再渲染返回键，避免出现两条）。
        */}
        <DetailTopBar
          statusBarHeight={statusBarHeight}
          onBack={() => void pop(componentId)}
          search={{
            placeholder: activeTab === 'albums' ? '搜索专辑名称' : '搜索歌手歌曲',
            value: activeTab === 'albums' ? albumSearchText : searchText,
            onChangeText:
              activeTab === 'albums' ? setAlbumSearchText : handleSongsSearchTextChanged,
          }}
        />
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
            locateListId={`artist_detail_${artistId}`}
            playListOnPress={true}
            onPlayList={onPlayList}
            onRefresh={onRefresh}
            onLoadMore={onLoadMoreSongs}
            onListUpdate={handleListUpdate}
            playingId={playingId}
            ListHeaderComponent={songsHeader}
            selectionActionsInHeader
            variant="card"
            showIndex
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
      </View>
    )
  }
)

export default memo(SongList)
