import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TouchableOpacity, View } from 'react-native'
import PageContent from '@/components/PageContent'
import Header, { type AlbumArtistItem, type AlbumDetailInfo } from './Header'
import useDetailPageBaseColor from '@/utils/hooks/useDetailPageBaseColor'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
// ⚠️ 直接复用首页横屏那根侧栏，不要另写一份（能复用就绝不自写）
import Aside from '@/screens/Home/Horizontal/Aside'
import wyApi from '@/utils/musicSdk/wy/album'
import txApi from '@/utils/musicSdk/tx/album'
import kgApi from '@/utils/musicSdk/kg/album'
import wyUserApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import { pop } from '@/navigation'
import { createStyle, toast } from '@/utils/tools'
import { setComponentId } from '@/core/common'
import { playOnlineList } from '@/core/list'
import PlayerBar from '@/components/player/PlayerBar'
import { Icon } from '@/components/common/Icon'
import { COMPONENT_IDS, LIST_IDS } from '@/config/constant.ts'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { useTheme } from '@/store/theme/hook'
import { useMyList } from '@/store/list/hook'
import { useI18n } from '@/lang'
import playerState from '@/store/player/state'
import listState from '@/store/list/state'
import { usePlayerMusicInfo } from '@/store/player/hook.ts'
import { useIsTxAlbumSubscribed, useIsWyAlbumSubscribed } from '@/store/user/hook.ts'
import {
  addTxSubscribedAlbum,
  addWySubscribedAlbum,
  removeTxSubscribedAlbum,
  removeWySubscribedAlbum,
} from '@/store/user/action'
import { type SubscribedAlbumInfo } from '@/store/user/state'
import { filterOnlineList } from '@/utils/listSearch'
import { findCollectedAlbum, handleCollectAlbum } from './listAction'
import { log } from '@/utils/log'

const getApi = (source: string) => {
  if (source === 'tx') return txApi
  if (source === 'kg') return kgApi
  return wyApi
}

export default memo(({ componentId, albumInfo }: { componentId: string; albumInfo: any }) => {
  log.info('[AlbumDetail] === 专辑详情页初始化 ===', {
    componentId,
    albumInfo,
    albumSource: albumInfo.source,
    albumId: albumInfo.id,
    albumMid: albumInfo.mid,
    albumName: albumInfo.name,
    timestamp: new Date().toISOString(),
  })
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const listRef = useRef<OnlineListType>(null)
  const playerMusicInfo = usePlayerMusicInfo()
  const myList = useMyList()
  const [albumDetail, setAlbumDetail] = useState<{
    info: any
    list: LX.Music.MusicInfoOnline[]
  }>({ info: null, list: [] })
  /**
   * 专辑**全量**列表（未被搜索裁剪）。
   * ⚠️ 必须与「列表当前显示的内容」分开存：搜索时喂给 OnlineList 的是筛选结果，
   * 但歌曲数、以及「收藏到本地」都要用全量，否则会缩水。
   */
  const fullListRef = useRef<LX.Music.MusicInfoOnline[]>([])
  const [searchText, setSearchText] = useState('')
  const [isFuzzySearch, setIsFuzzySearch] = useState(true)
  const [showSearchBar, setShowSearchBar] = useState(false)
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false)
  const [selectMode, setSelectMode] = useState<'single' | 'range'>('single')
  const [isSelectAll, setIsSelectAll] = useState(false)

  // ⚠️ 横屏下专辑详情也保留首页那根左侧导航栏（竖屏完全没有侧栏，保持原样）。
  // 尺寸取 useWindowSize（首帧即真实值），不做 onLayout 测量。
  const { width: winWidth, height: winHeight } = useWindowSize()
  const isLandscape = winWidth > winHeight

  const source = albumInfo.source
  /** 三平台取专辑详情的入参口径不同：QQ 用 albumMid，网易/酷狗用数字 id */
  const albumParam = source === 'tx' ? albumInfo.mid : albumInfo.id
  /** 本地收藏与播放列表用的专辑标识（QQ 的 id 实际是 mid，统一用 mid 兜底） */
  const albumId = albumInfo.mid || albumInfo.id
  const playListId = `album_${albumId}`

  /**
   * 专辑收藏归属：**只有网易云和 QQ 支持收藏专辑到在线账号**，其余平台没有专辑收藏接口，
   * 退化为「收藏到本地『我的列表』」（与收藏普通歌单同一套逻辑）。
   */
  const supportsOnlineCollect = source === 'wy' || source === 'tx'

  const isWySubscribed = useIsWyAlbumSubscribed(albumInfo.id)
  // QQ 收藏专辑用的是**数字专辑 ID**（numericAlbumId），不是 albumInfo.id（对 tx 而言实际是 mid）
  const isTxSubscribed = useIsTxAlbumSubscribed(albumInfo.numericAlbumId)
  const isSubscribed = source === 'tx' ? isTxSubscribed : isWySubscribed

  /** 本地「我的列表」里这张专辑对应的列表是否还在（用户可能在别处把它删了） */
  const isCollected = useMemo(() => {
    const collected = findCollectedAlbum(albumId, source)
    return !!collected && myList.some((l) => l.id === collected.id)
  }, [myList, albumId, source])

  useEffect(() => {
    const handleJumpPosition = () => {
      let listId = playerState.playMusicInfo.listId
      if (listId === LIST_IDS.TEMP) listId = listState.tempListMeta.id
      if (listId !== playListId) return

      const musicInfo = playerState.playMusicInfo.musicInfo
      if (musicInfo) {
        listRef.current?.scrollToInfo(musicInfo as LX.Music.MusicInfoOnline)
      }
    }
    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [playListId])

  useEffect(() => {
    log.info('[AlbumDetail] === 开始加载专辑详情 ===', {
      albumId: albumInfo.id,
      albumMid: albumInfo.mid,
      albumSource: albumInfo.source,
      albumName: albumInfo.name,
    })
    setComponentId(COMPONENT_IDS.ALBUM_DETAIL_SCREEN, componentId)
    log.info('[AlbumDetail] === 设置列表状态为loading ===')
    listRef.current?.setStatus('loading')

    const api = getApi(source)

    api
      .getAlbum(albumParam)
      .then((data) => {
        log.info('[AlbumDetail] 专辑加载成功', {
          albumId: albumInfo.id,
          listLength: data.list?.length || 0,
        })
        fullListRef.current = data.list ?? []
        setAlbumDetail(data)
        listRef.current?.setList(data.list ?? [])
        listRef.current?.setStatus('idle')
      })
      .catch((err) => {
        toast('获取专辑信息失败')
        listRef.current?.setStatus('error')
      })
  }, [componentId, albumParam, source])

  const onRefresh = useCallback(() => {
    log.info('[AlbumDetail] === 下拉刷新专辑详情 ===', {
      albumId: albumInfo.id,
      albumMid: albumInfo.mid,
      albumSource: albumInfo.source,
    })
    listRef.current?.setStatus('refreshing')

    const refreshApi = getApi(source)

    refreshApi
      .getAlbum(albumParam)
      .then((data) => {
        log.info('[AlbumDetail] === 刷新专辑详情成功 ===', {
          albumId: albumInfo.id,
          listLength: data.list.length,
        })
        fullListRef.current = data.list ?? []
        setAlbumDetail(data)
        listRef.current?.setList(data.list ?? [])
        listRef.current?.setStatus('idle')
      })
      .catch((err) => {
        log.error('[AlbumDetail] === 刷新专辑详情失败 ===', {
          albumId: albumInfo.id,
          error: err.message,
        })
        toast('刷新专辑信息失败')
        listRef.current?.setStatus('error')
      })
  }, [albumInfo.id, albumInfo.mid, source, albumParam])

  /**
   * 取「当前列表里正在显示的歌曲」。
   * ⚠️ 不能用 albumDetail.list：搜索时显示的是筛选结果，行号只在显示列表里有意义，
   * 用全量列表按下标取会播错歌。`getList()` 拿到的就是 OnlineList 内部当前列表。
   */
  const getDisplayedList = useCallback(() => {
    const displayed = listRef.current?.getList()
    return displayed?.length ? displayed : fullListRef.current
  }, [])

  const handlePlayList = useCallback(
    (index: number) => {
      const list = getDisplayedList()
      log.info('[AlbumDetail] === 点击播放专辑 ===', {
        albumId: albumInfo.id,
        albumSource: albumInfo.source,
        playIndex: index,
        totalSongs: list.length,
      })
      if (!list.length) {
        log.warn('[AlbumDetail] === 无法播放，专辑列表为空 ===', {
          albumId: albumInfo.id,
        })
        return
      }
      log.info('[AlbumDetail] === 调用playOnlineList ===', {
        listId: playListId,
        playIndex: index,
        totalSongs: list.length,
      })
      void playOnlineList(playListId, list, index)
      log.info('[AlbumDetail] === 播放请求已发送 ===')
    },
    [getDisplayedList, playListId, albumInfo.id, albumInfo.source]
  )

  /** 控制卡的「播放全部」：与点第一行同等效果，播放当前显示列表 */
  const handlePlayAll = useCallback(() => {
    const list = getDisplayedList()
    if (!list.length) {
      toast('专辑加载失败，请返回重试')
      return
    }
    void playOnlineList(playListId, list, 0)
  }, [getDisplayedList, playListId])

  const searchTextRef = useRef('')
  useEffect(() => {
    searchTextRef.current = searchText
    if (!fullListRef.current.length) return
    const filtered = searchText.trim()
      ? filterOnlineList(fullListRef.current, searchText, isFuzzySearch)
      : fullListRef.current
    listRef.current?.setList(filtered)
  }, [searchText, isFuzzySearch])

  const handleListUpdate = useCallback((newList: LX.Music.MusicInfoOnline[]) => {
    // ⚠️ setList() 也会回调到这里，搜索时同样会走一遍。
    // 搜索中的列表是被裁剪过的，那时不能拿它当「专辑全量」，否则歌曲数与本地收藏都会缩水。
    if (searchTextRef.current.trim()) return
    fullListRef.current = newList
    log.info('[AlbumDetail] === 列表数据更新 ===', {
      oldListLength: fullListRef.current.length,
      newListLength: newList.length,
    })
    setAlbumDetail((prev) => ({
      ...prev,
      list: newList,
    }))
  }, [])

  const toggleSubscribe = useCallback(() => {
    // QQ 音乐：收藏专辑走 music.musicasset.AlbumFavWrite，需要数字专辑 ID
    if (source === 'tx') {
      const numericId = albumInfo.numericAlbumId
      if (!numericId) {
        toast('正在加载专辑信息，请稍后...')
        return
      }
      const newSubState = !isTxSubscribed
      txUserApi
        .favAlbum(numericId, newSubState)
        .then(() => {
          toast(newSubState ? '收藏成功' : '取消收藏成功')
          if (newSubState) {
            const albumInfoForStore: SubscribedAlbumInfo = {
              id: numericId,
              name: albumInfo.name,
              picUrl: albumInfo.picUrl || albumInfo.img,
              artists: albumInfo.artists,
              publishTime: albumInfo.publishTime,
              size: albumInfo.size,
            }
            addTxSubscribedAlbum(albumInfoForStore)
          } else {
            removeTxSubscribedAlbum(numericId)
          }
        })
        .catch((err: any) => {
          toast(`操作失败: ${err.message}`)
        })
      return
    }

    if (!albumInfo.id) {
      toast('正在加载专辑信息，请稍后...')
      return
    }
    const newSubState = !isSubscribed
    wyUserApi
      .subAlbum(String(albumInfo.id), newSubState)
      .then(() => {
        toast(newSubState ? '收藏成功' : '取消收藏成功')
        if (newSubState) {
          const albumInfoForStore: SubscribedAlbumInfo = {
            id: albumInfo.id,
            name: albumInfo.name,
            picUrl: albumInfo.picUrl || albumInfo.img,
            artists: albumInfo.artists,
            publishTime: albumInfo.publishTime,
            size: albumInfo.size,
          }
          addWySubscribedAlbum(albumInfoForStore)
        } else {
          removeWySubscribedAlbum(albumInfo.id)
        }
      })
      .catch((err: any) => {
        toast(`操作失败: ${err.message}`)
      })
  }, [source, albumInfo, isTxSubscribed, isSubscribed])

  /** 收藏到本地「我的列表」（平台不支持在线收藏专辑时；已收藏过则问「是否更新」） */
  const handleCollect = useCallback(() => {
    void handleCollectAlbum({
      albumId,
      source,
      name: albumInfo.name || '未命名专辑',
      list: fullListRef.current,
    })
  }, [albumId, source, albumInfo.name])

  const handleSearchTextChanged = useCallback((text: string) => {
    setSearchText(text)
  }, [])

  const handleToggleSearch = useCallback(() => {
    setShowSearchBar((prev) => {
      if (prev) {
        setSearchText('')
        setIsFuzzySearch(true)
      } else {
        // 头部与列表一体滚动：搜索栏在头部内部，展开前先回到顶部，否则输入框会留在屏幕外
        listRef.current?.scrollToTop(false)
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

  const handleMultiSelectModeChange = useCallback((isMulti: boolean) => {
    setIsMultiSelectMode(isMulti)
    if (!isMulti) {
      setIsSelectAll(false)
      setSelectMode('single')
    }
  }, [])

  const handleSwitchSelectMode = useCallback((mode: 'single' | 'range') => {
    setSelectMode(mode)
    listRef.current?.switchSelectMode(mode)
  }, [])

  const handleSelectAll = useCallback((isAll: boolean) => {
    setIsSelectAll(isAll)
    listRef.current?.selectAll(isAll)
  }, [])

  const handleExitSelectMode = useCallback(() => {
    listRef.current?.exitMultiSelectMode()
  }, [])

  const handleBatchDownload = useCallback(() => {
    listRef.current?.batchDownload()
  }, [])

  /** 控制卡的「批量操作」：进入多选模式（与长按歌曲行同等效果） */
  const handleBatchOperate = useCallback(() => {
    listRef.current?.enterMultiSelectMode()
  }, [])

  const displayAlbumInfo = useMemo(() => {
    const info = {
      ...albumInfo,
      ...(albumDetail.info || {}),
      publishTime: albumDetail.info?.publishTime || albumInfo.publishTime || '',
      total: albumDetail.list.length || albumDetail.info?.total || albumDetail.info?.size,
    }
    log.info('[AlbumDetail] === displayAlbumInfo构造 ===', {
      albumId: albumInfo.id,
      albumInfoPublishTime: albumInfo.publishTime,
      albumDetailInfoPublishTime: albumDetail.info?.publishTime,
      resultPublishTime: info.publishTime,
      hasAlbumDetail: !!albumDetail.info,
    })
    return info
  }, [albumInfo, albumDetail.info, albumDetail.list])

  /**
   * 归一化成头部认识的 `AlbumDetailInfo`。
   * ⚠️ 三平台字段差异都在这里抹平（网易 `picUrl/description/artists`、QQ `picUrl/artists`（无简介）、
   * 酷狗 `img/desc/author` 字符串），头部不再做任何字段兜底。
   * ⚠️ 歌曲数用「全量列表长度」优先，接口的 size/total 只作兜底。
   */
  const detailInfo = useMemo<AlbumDetailInfo>(() => {
    const raw = displayAlbumInfo as any
    const artists: AlbumArtistItem[] =
      Array.isArray(raw.artists) && raw.artists.length
        ? raw.artists.map((a: any) => ({
            id: a?.id,
            mid: a?.mid,
            name: a?.name || '',
            picUrl: a?.picUrl,
          }))
        : // 酷狗专辑接口只给作者名字符串，没有歌手 id（不可点击）
          raw.author
          ? [{ name: String(raw.author) }]
          : []
    return {
      name: raw.name || '',
      picUrl: raw.picUrl || raw.img || '',
      publishTime: raw.publishTime || '',
      desc: raw.description || raw.desc || '',
      total: fullListRef.current.length || raw.total || raw.size || 0,
      artists,
      source: String(raw.source || ''),
    }
  }, [displayAlbumInfo, albumDetail.list])

  /*
    页面底色 = 主题底 + 少量封面主色。`PageContent` 的内容层铺它，
    头部渐变（Header）也收敛到同一个色 —— 同色才不会在交界处露出硬边，
    同时底色不再是纯白，与上方渐变之间不会有肉眼可见的割裂。
  */
  const pageBaseColor = useDetailPageBaseColor(detailInfo.picUrl)

  log.info('[AlbumDetail] === 界面渲染诊断 ===', {
    albumId: albumInfo.id,
    hasAlbumDetail: !!albumDetail.info,
    displayAlbumName: displayAlbumInfo.name,
    displayAlbumPicUrl: displayAlbumInfo.picUrl || displayAlbumInfo.img,
    displayAlbumPublishTime: displayAlbumInfo.publishTime,
    displayAlbumArtists: displayAlbumInfo.artists,
    displayAlbumSource: displayAlbumInfo.source,
    albumDetailInfoPublishTime: albumDetail.info?.publishTime,
    albumDetailInfoArtists: albumDetail.info?.artists,
    songsListLength: albumDetail.list.length,
    timestamp: new Date().toISOString(),
  })

  const ListHeaderComponent = useMemo(
    () => (
      <Header
        detailInfo={detailInfo}
        componentId={componentId}
        collectMode={supportsOnlineCollect ? 'online' : 'local'}
        isCollected={isCollected}
        collectLabel={t(isCollected ? 'update_album' : 'collect_album')}
        onCollect={handleCollect}
        onSubscribePress={supportsOnlineCollect ? toggleSubscribe : undefined}
        isSubscribed={isSubscribed}
        showSearchBar={showSearchBar}
        searchText={searchText}
        isFuzzySearch={isFuzzySearch}
        onToggleSearch={handleToggleSearch}
        onSearchTextChanged={handleSearchTextChanged}
        onToggleSearchMode={handleToggleSearchMode}
        isMultiSelectMode={isMultiSelectMode}
        selectMode={selectMode}
        onSwitchSelectMode={handleSwitchSelectMode}
        onSelectAll={handleSelectAll}
        onExitSelectMode={handleExitSelectMode}
        onBatchDownload={handleBatchDownload}
        onBatchOperate={handleBatchOperate}
        isSelectAll={isSelectAll}
        onPlayAll={handlePlayAll}
      />
    ),
    [
      detailInfo,
      componentId,
      supportsOnlineCollect,
      isCollected,
      t,
      handleCollect,
      toggleSubscribe,
      isSubscribed,
      showSearchBar,
      searchText,
      isFuzzySearch,
      handleToggleSearch,
      handleSearchTextChanged,
      handleToggleSearchMode,
      isMultiSelectMode,
      selectMode,
      handleSwitchSelectMode,
      handleSelectAll,
      handleExitSelectMode,
      handleBatchDownload,
      handleBatchOperate,
      isSelectAll,
      handlePlayAll,
    ]
  )

  return (
    /*
      ⚠️ disableBackground：本页自己绘制整块高斯渐变头部（末端收敛到页面底色），
      必须让内容层铺不透明的底色，否则「自定义背景图 / 动态封面」会在头部渐变之下露出来
      —— 表现为头部下方突然切到壁纸、一条硬边（与歌手详情页同一处理，songlist 页则是根容器自己铺色）。
      ⚠️ contentBackgroundColor 必须与头部收敛终点同色（`useDetailPageBaseColor`）：
      铺的是「主题底 + 少量封面主色」，不再是纯白 —— 否则底部一片死白、与上方渐变割裂。
    */
    <PageContent disableBackground contentBackgroundColor={pageBaseColor}>
      <View style={styles.container}>
        {/* ⚠️ 横屏保留左侧导航栏（与首页横屏、歌手详情页一致），竖屏不渲染。
            点侧栏项先 pop 掉本页再切页，否则只改了首页当前页、被本页盖住，看起来像点了没反应 */}
        {isLandscape ? <Aside onNavigate={() => void pop(componentId)} /> : null}
        <View style={styles.contentCol}>
          {/* 返回键：固定浮层，列表怎么滚都在（与歌手/歌单详情页一致，只有箭头本体） */}
          <View
            style={[styles.backButtonWrap, { paddingTop: statusBarHeight }]}
            pointerEvents="box-none"
          >
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => void pop(componentId)}
              style={styles.backBtn}
            >
              <Icon name="chevron-left" color={theme['c-font']} size={26} />
            </TouchableOpacity>
          </View>

          <OnlineList
            componentId={componentId}
            ref={listRef}
            listId="album"
            forcePlayList={true}
            onPlayList={handlePlayList}
            onLoadMore={() => {}}
            onRefresh={onRefresh}
            onListUpdate={handleListUpdate}
            playingId={playerMusicInfo.id}
            ListHeaderComponent={ListHeaderComponent}
            onMultiSelectModeChange={handleMultiSelectModeChange}
            hideMultipleModeBar={true}
          />
          {/* isHome={isLandscape}：只在横屏传，用来复用播放栏「为左侧侧栏预留 68dp」的既有逻辑；
              竖屏不传，播放栏行为与以前完全一致 */}
          <PlayerBar componentId={componentId} isHome={isLandscape} />
        </View>
      </View>
    </PageContent>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
    position: 'relative',
  },
  contentCol: {
    flex: 1,
    position: 'relative',
  },
  backButtonWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 10,
    paddingLeft: 12,
    paddingBottom: 8,
  },
  backBtn: {
    padding: 4,
  },
})
