import {forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState} from 'react'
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
  songs: { list: any[], hasMore: boolean, page: number, loading: boolean, sort: string }
  albums: { list: any[], hasMore: boolean, page: number, loading: boolean }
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
  /** 外部控制的多选模式状态 */
  isMultiSelectMode?: boolean
  selectMode?: 'single' | 'range'
  isSelectAll?: boolean
  onSwitchSelectMode?: (mode: 'single' | 'range') => void
  onSelectAll?: (isAll: boolean) => void
  onExitSelectMode?: () => void
  onBatchDownload?: () => void
  /** 通知外部多选模式变化 */
  onMultiSelectModeChange?: (isMultiSelect: boolean) => void
}

interface SongListRef {
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void
  /**
   * 多选模式的**执行侧**。浮动多选栏挂在页面底部（`ArtistDetail/index.tsx`），
   * 而真正能改列表选中态的是本文件里的 `OnlineList`（`songListRef`），
   * 所以浮动栏的点击必须经这里转发下来，否则只会改父级状态、列表毫无反应。
   */
  switchSelectMode: (mode: 'single' | 'range') => void
  selectAll: (isAll: boolean) => void
  exitMultiSelectMode: () => void
  batchDownload: () => void
}

const SongList = forwardRef<SongListRef, SongListProps>(({
  componentId,
  artist,
  source,
  artistId,
  songs, albums, activeTab, onTabChange,
  onSortChange,
  onLoadMoreSongs, onLoadMoreAlbums,
  onRefresh,
  playingId,
  albumViewMode, onAlbumViewModeChange,
  onSongListUpdate,
  isMultiSelectMode: externalIsMultiSelectMode = false,
  selectMode: externalSelectMode = 'single',
  isSelectAll: externalIsSelectAll = false,
  onSwitchSelectMode,
  onSelectAll,
  onExitSelectMode,
  onBatchDownload,
  onMultiSelectModeChange,
}, ref) => {
  const songListRef = useRef<OnlineListType>(null)
  const pagerViewRef = useRef<PagerView>(null)
  /**
   * 「所有歌曲」Tab 的搜索 / 控制卡状态。
   * ⚠️ 放在本文件而不是 index.tsx：喂给 OnlineList 的歌曲列表由这里负责（songListRef 在这里），
   * 搜索过滤必须和 setList 在同一处，否则会和分页加载互相覆盖。
   */
  const [showSearchBar, setShowSearchBar] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [isFuzzySearch, setIsFuzzySearch] = useState(true)
  /**
   * 「所有专辑」Tab 的搜索状态（**与歌曲 Tab 完全独立，不要合成一份**）。
   *
   * ⚠️ 两个 Tab 的搜索语义不同：歌曲 = 歌名 / 歌手 / 专辑名；专辑 = 只匹配专辑名。
   * 共用一份的话，在专辑 Tab 里输入的关键字会把歌曲列表也筛掉，
   * 切回歌曲 Tab 时内容莫名变少（反之亦然）。
   */
  const [showAlbumSearchBar, setShowAlbumSearchBar] = useState(false)
  const [albumSearchText, setAlbumSearchText] = useState('')
  const [albumIsFuzzySearch, setAlbumIsFuzzySearch] = useState(true)

  /**
   * 喂给列表的歌曲：搜索中就是筛选结果，否则是全量。
   * ⚠️ 与专辑详情页同规则 —— 搜索只裁剪「当前显示的内容」，
   * 播放全部 / 批量操作 / 歌曲数都跟着显示内容走。
   */
  const displayedSongs = useMemo(
    () => (searchText.trim() ? filterOnlineList(songs.list, searchText, isFuzzySearch) : songs.list),
    [songs.list, searchText, isFuzzySearch]
  )

  /**
   * 喂给专辑列表的专辑：专辑 Tab 搜索中就是筛选结果（**只按专辑名匹配**，用户明确要求）。
   * ⚠️ 与歌曲侧同规则：搜索只裁剪「当前显示的内容」，不动歌手的总曲库数 / 总专辑数。
   */
  const displayedAlbums = useMemo(
    () =>
      albumSearchText.trim()
        ? filterAlbumList(albums.list, albumSearchText, albumIsFuzzySearch)
        : albums.list,
    [albums.list, albumSearchText, albumIsFuzzySearch]
  )

  /** 控制卡「播放全部」：播放当前显示列表（搜索中就是筛选结果），从第一首开始 */
  const handlePlayAll = useCallback(() => {
    const displayed = songListRef.current?.getList()
    const list = displayed?.length ? displayed : songs.list
    if (!list.length) return
    void playOnlineList(`artist_detail_${artistId}`, list, 0)
  }, [songs.list, artistId])

  /**
   * 控制卡「播放全部」（「所有专辑」Tab）：专辑列表本身不可播放，所以这里播放**该歌手的全部歌曲**。
   * ⚠️ 不走 `songListRef.getList()`（那是歌曲 Tab 的显示列表，可能正被歌曲搜索筛过）——
   * 专辑 Tab 的播放入口应当与它自己的搜索状态无关。
   */
  const handlePlayAllFromAlbums = useCallback(() => {
    if (!songs.list.length) return
    void playOnlineList(`artist_detail_${artistId}`, songs.list, 0)
  }, [songs.list, artistId])

  /**
   * 控制卡的搜索按钮：展开 / 收起搜索栏。
   * ⚠️ 展开前先回到列表顶部 —— 头部与列表一体滚动，搜索栏在头部内部，
   * 否则输入框会留在屏幕外（与歌单/专辑详情页同一处理）。
   */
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

  /**
   * 「所有专辑」Tab 的搜索开关。
   * ⚠️ 不像歌曲侧那样先 `scrollToTop`：专辑列表（`AlbumList`）没有对外暴露滚动方法，
   * 而搜索按钮本身就在头部里，能点到它就说明头部（含搜索栏）正可见，不需要先回顶。
   */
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

  /** 控制卡「批量操作」：进入多选模式（与长按歌曲行同等效果） */
  const handleBatchOperate = useCallback(() => {
    songListRef.current?.enterMultiSelectMode()
  }, [])

  /**
   * 整块头部（封面+信息+控制卡+Tab）作为两个列表的 ListHeaderComponent，
   * 跟随列表一起滚动，界面成为一体，封面不再常驻。
   * ⚠️ 两个 Tab 各一份：搜索状态、播放全部口径、可用按钮都不同（控制卡内容见 Header 里的 panel 分支）。
   * ⚠️ 多选相关 props 不传：多选栏已挪到页面底部的浮动栏（`FloatingMultiSelectBar`）。
   */
  const buildHeader = useCallback(
    (page: 'songs' | 'albums') => {
      const isSongs = page === 'songs'
      return (
        <Header
          artist={artist}
          componentId={componentId}
          /* 每个 Tab 传自己的页号，头部据此决定 Tab 高亮、控制卡内容与搜索占位文案 */
          activeTab={page}
          source={source}
          songs={songs}
          albumViewMode={albumViewMode}
          onTabChange={onTabChange}
          onSortChange={onSortChange}
          onAlbumViewModeChange={onAlbumViewModeChange}
          /* 歌曲 Tab：播放当前显示的歌曲；专辑 Tab：播放该歌手的全部歌曲 */
          onPlayAll={isSongs ? handlePlayAll : handlePlayAllFromAlbums}
          /* 批量操作只有歌曲列表支持 */
          onBatchOperate={isSongs ? handleBatchOperate : undefined}
          /* 搜索：两个 Tab 各一套状态，语义也不同（歌曲三字段 / 专辑只匹配专辑名） */
          onToggleSearch={isSongs ? handleToggleSearch : handleToggleAlbumSearch}
          onSearchTextChanged={isSongs ? setSearchText : setAlbumSearchText}
          onToggleSearchMode={isSongs ? handleToggleSearchMode : handleToggleAlbumSearchMode}
          showSearchBar={isSongs ? showSearchBar : showAlbumSearchBar}
          searchText={isSongs ? searchText : albumSearchText}
          isFuzzySearch={isSongs ? isFuzzySearch : albumIsFuzzySearch}
        />
      )
    },
    [artist, componentId, source, songs, albumViewMode, onTabChange, onSortChange, onAlbumViewModeChange, handlePlayAll, handlePlayAllFromAlbums, handleBatchOperate, handleToggleSearch, handleToggleAlbumSearch, handleToggleSearchMode, handleToggleAlbumSearchMode, showSearchBar, showAlbumSearchBar, searchText, albumSearchText, isFuzzySearch, albumIsFuzzySearch]
  )

  /**
   * ⚠️ 必须传**元素**（`useMemo` 出来的 JSX），不能传函数：
   * VirtualizedList 对函数式 `ListHeaderComponent` 会 `createElement(它)`，而函数身份会随 deps 变化
   * （打字时 searchText 一改就变）→ element type 跟着变 → 整个头部被卸载重建 →
   * 搜索框每输入一个字就失焦、键盘收起。传元素时 type 恒为 `Header`，只做 props 更新
   * （歌单 / 专辑详情页本来就是这么传的）。
   */
  const songsHeader = useMemo(() => buildHeader('songs'), [buildHeader])
  const albumsHeader = useMemo(() => buildHeader('albums'), [buildHeader])

  const onPlayList = useCallback((index: number) => {
    // ⚠️ 行号只在「当前显示列表」里有意义：搜索时显示的是筛选结果，
    // 拿全量列表按下标取会播错歌（与专辑详情页同一处理）
    const displayed = songListRef.current?.getList()
    const list = displayed?.length ? displayed : songs.list
    if (!list.length) return
    void playOnlineList(`artist_detail_${artistId}`, list, index)
  }, [songs.list, artistId])

  useEffect(() => {
    const pageIndex = activeTab === 'songs' ? 0 : 1
    pagerViewRef.current?.setPage(pageIndex)
  }, [activeTab])

  const onPageSelected = useCallback((event: PagerViewOnPageSelectedEvent) => {
    const newTab = event.nativeEvent.position === 0 ? 'songs' : 'albums'
    if (newTab !== activeTab) {
      onTabChange(newTab)
    }
  }, [activeTab, onTabChange])

  const handleMultiSelectModeChange = useCallback((isMulti: boolean) => {
    onMultiSelectModeChange?.(isMulti)
  }, [onMultiSelectModeChange])

  const handleSwitchSelectMode = useCallback((mode: 'single' | 'range') => {
    onSwitchSelectMode?.(mode)
    songListRef.current?.switchSelectMode(mode)
  }, [onSwitchSelectMode])

  const handleSelectAll = useCallback((isAll: boolean) => {
    onSelectAll?.(isAll)
    songListRef.current?.selectAll(isAll)
  }, [onSelectAll])

  const handleExitSelectMode = useCallback(() => {
    onExitSelectMode?.()
    songListRef.current?.exitMultiSelectMode()
  }, [onExitSelectMode])

  const handleBatchDownload = useCallback(() => {
    onBatchDownload?.()
    songListRef.current?.batchDownload()
  }, [onBatchDownload])

  /**
   * 对外暴露的 ref。⚠️ 放在所有 handle* 之后定义（工厂里直接引用这些 const，
   * 定义在前面会踩 TDZ）。多选四个动作全部转发到上面的 handle*，**不要在这里另写一份**：
   * 那些 handle* 已经同时负责「通知外部状态」和「驱动 OnlineList」。
   */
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
      // ⚠️ 喂的是「当前显示的内容」（搜索中就是筛选结果），不是全量
      songListRef.current?.setList(displayedSongs, songs.page > 1, false)
    }
  }, [songs.list, displayedSongs, songs.loading, songs.hasMore, songs.page, activeTab])

  /**
   * ⚠️ setList() 自身也会回调到这里。搜索中列表是被裁剪过的，
   * 不能拿它当歌手的全量歌曲回写（否则退出搜索后歌曲会永久变少）。
   */
  const handleListUpdate = useCallback((newList: LX.Music.MusicInfoOnline[]) => {
    if (searchText.trim()) return
    onSongListUpdate(newList)
  }, [onSongListUpdate, searchText])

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
          /* 列表内手动点选到「已选 == 全部」或从满选回退时，把结果上报给页面，
             让底部浮动栏的「全选 / 取消全选」文案跟着变。
             ⚠️ 这里只上报，不要回调 `handleSelectAll`（那个会反过来再调 list.selectAll，
             会把区间选择强行扩成全选）。 */
          onSelectAllChange={onSelectAll}
          hideMultipleModeBar={true}
        />
      </View>
      <View key="2" style={{ flex: 1 }}>
        <AlbumList
          componentId={componentId}
          /* 搜索中喂筛选结果（只按专辑名匹配），否则是全量 */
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
})

export default memo(SongList)
