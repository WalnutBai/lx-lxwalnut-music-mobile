import { memo, useEffect, useRef, useState, useCallback } from 'react'
import { View, TouchableOpacity } from 'react-native'
import PageContent from '@/components/PageContent'
import SongList from './SongList'
// ⚠️ 封面地址推导只有 Header 那一份（getArtistPic）—— 页面底色与头部渐变必须依据同一张图取色
import { getArtistPic } from './Header'
import useDetailPageBaseColor from '@/utils/hooks/useDetailPageBaseColor'
// ⚠️ 直接复用首页横屏那根侧栏，不要另写一份（能复用就绝不自写）
import Aside from '@/screens/Home/Horizontal/Aside'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { Icon } from '@/components/common/Icon'
import { pop } from '@/navigation'
import wyApi from '@/utils/musicSdk/wy/artist'
import txApi from '@/utils/musicSdk/tx/artist'
import kgApi from '@/utils/musicSdk/kg/artist'
import { toast } from '@/utils/tools'
import { setComponentId } from '@/core/common'
import PlayerBar from '@/components/player/PlayerBar'
import { createStyle } from '@/utils/tools'
import {
  getArtistCache,
  setArtistCache,
  clearArtistCache,
  getArtistDetailCache,
  setArtistDetailCache,
} from '@/core/cache'
import { useSettingValue } from '@/store/setting/hook.ts'
import playerState from '@/store/player/state'
import listState from '@/store/list/state'
import { LIST_IDS } from '@/config/constant'
import { type OnlineListType } from '@/components/OnlineList'
import { usePlayerMusicInfo } from '@/store/player/hook.ts'
import { log } from '@/utils/log'
import FloatingMultiSelectBar from '@/components/FloatingMultiSelectBar'

const SONG_LIMIT = 100
const ALBUM_LIMIT = 100

const getApi = (source) => {
  if (source === 'tx') return txApi
  if (source === 'kg') return kgApi
  return wyApi
}

const getArtistParam = (artistInfo) => {
  if (artistInfo.source === 'tx') return artistInfo.mid || artistInfo.id
  if (artistInfo.source === 'kg') return artistInfo.id
  return artistInfo.id
}

/**
 * 歌手页在「来源列表 ID」（`artist_detail_xxx`）里使用的标识。
 *
 * ⚠️ 不能直接用 `artistInfo.id`：这个后缀会被 `appEvent.jumpListPosition` **同时当作 id 和 mid**
 * 回填成导航参数（`{ id, mid }`），再喂给 `getArtistParam` 去请求详情。
 * 而 QQ 的 `GetHomepageHeader` 只吃歌手 **mid** —— 2026-09-17 实测传数字 id 直接返回
 * `req.code 26009`，`getDetail` 重试 3 次后抛错，用户看到的就是「QQ 歌手详情页不加载」，
 * 且拿不到 songNum → 控制卡退回显示「已加载条数」（同一个根因的另一半现象）。
 * QQ 歌曲里 `artists[0].id` 是数字、`mid` 才是那串字符串，列表中必须存 mid。
 * 网易 / 酷狗的接口认的就是 `id`，这两个平台返回值不变。
 */
const getArtistListKey = (artistInfo) => String(getArtistParam(artistInfo) || '')

export default memo(
  ({
    componentId,
    artistInfo,
  }: {
    componentId: string
    artistInfo: { id: string; mid?: string; name: string; source?: string }
  }) => {
    const [artistDetail, setArtistDetail] = useState(null)
    const [songs, setSongs] = useState({
      list: [],
      hasMore: true,
      page: 1,
      loading: false,
      sort: 'hot',
    })
    const [albums, setAlbums] = useState({ list: [], hasMore: true, page: 1, loading: false })
    const [activeTab, setActiveTab] = useState<'songs' | 'albums'>('songs')
    const albumViewMode = useSettingValue('artistDetail.albumViewMode')
    const songListRef = useRef<any>(null)
    const pendingScrollInfoRef = useRef<LX.Music.MusicInfoOnline | null>(null)
    const isFirstSortEffect = useRef(true)
    const playerMusicInfo = usePlayerMusicInfo()
    const statusBarHeight = useStatusbarHeight()
    // ⚠️ 横屏下歌手详情也保留首页那根左侧导航栏（竖屏完全没有侧栏，保持原样）。
    // 尺寸取 useWindowSize（首帧即真实值），不做 onLayout 测量。
    const { width: winWidth, height: winHeight } = useWindowSize()
    const isLandscape = winWidth > winHeight
    // 多选模式状态
    const [isMultiSelectMode, setIsMultiSelectMode] = useState(false)
    const [selectMode, setSelectMode] = useState<'single' | 'range'>('single')
    const [isSelectAll, setIsSelectAll] = useState(false)

    const handleSongListUpdate = useCallback((newList: LX.Music.MusicInfoOnline[]) => {
      setSongs((prev) => ({
        ...prev,
        list: newList,
      }))
    }, [])

    useEffect(() => {
      const handleJumpPosition = () => {
        let listId = playerState.playMusicInfo.listId
        if (listId === LIST_IDS.TEMP) listId = listState.tempListMeta.id
        if (listId !== `artist_detail_${getArtistListKey(artistInfo)}`) return

        const musicInfo = playerState.playMusicInfo.musicInfo as LX.Music.MusicInfoOnline
        if (musicInfo) {
          if (songs.list.length) {
            songListRef.current?.scrollToInfo(musicInfo)
          } else {
            pendingScrollInfoRef.current = musicInfo
          }
        }
      }

      global.app_event.on('jumpListPosition', handleJumpPosition)
      return () => {
        global.app_event.off('jumpListPosition', handleJumpPosition)
      }
    }, [artistInfo.id, songs.list])
    useEffect(() => {
      if (pendingScrollInfoRef.current && songs.list.length) {
        setTimeout(() => {
          if (songListRef.current) {
            songListRef.current.scrollToInfo(pendingScrollInfoRef.current)
            pendingScrollInfoRef.current = null
          }
        }, 300)
      }
    }, [songs.list])

    useEffect(() => {
      setComponentId('ARTIST_DETAIL', componentId)
      const api = getApi(artistInfo.source)
      const artistParam = getArtistParam(artistInfo)

      const cachedDetail = getArtistDetailCache(artistParam)
      if (cachedDetail) {
        setArtistDetail(cachedDetail)
      } else {
        api
          .getDetail(artistParam)
          .then((data) => {
            // ⚠️ 缓存键必须与上面 getArtistDetailCache / clearArtistCache 用同一个（= 请求参数，
            // QQ 是 mid）。原来这里写的是 artistInfo.id（QQ 是数字 id），读 / 写 / 清三把钥匙对不上，
            // 结果详情缓存永不命中、下拉刷新也清不掉。
            setArtistDetailCache(artistParam, data)
            setArtistDetail(data)
          })
          .catch((err) => {
            log.error(
              `SEARCH artist_detail_load_failed source=${artistInfo.source} id=${artistParam} reason=${err?.message ?? 'unknown'}`
            )
            toast('获取歌手信息失败')
          })
      }
    }, [componentId, artistInfo.id, artistInfo.source])

    const loadSongs = useCallback(
      (sort, page, isRefresh = false) => {
        const currentApi = getApi(artistInfo.source)
        const currentArtistParam = getArtistParam(artistInfo)
        const cacheKey = `${currentArtistParam}_songs_${sort}_${page}`

        const cachedData = getArtistCache(cacheKey)
        if (!isRefresh && cachedData) {
          setSongs((p) => ({
            ...p,
            list: page === 1 ? cachedData.list : [...p.list, ...cachedData.list],
            hasMore: cachedData.hasMore,
            page: page + 1,
            loading: false,
            sort,
          }))
          return
        }

        setSongs((prev) => {
          if (!isRefresh && (prev.loading || !prev.hasMore)) {
            return prev
          }
          const offset = (page - 1) * SONG_LIMIT
          currentApi
            .getSongs(currentArtistParam, sort, SONG_LIMIT, offset)
            .then((data) => {
              setArtistCache(cacheKey, { list: data.list, hasMore: data.hasMore })

              setSongs((p) => ({
                ...p,
                list: page === 1 ? data.list : [...p.list, ...data.list],
                hasMore: data.hasMore,
                page: page + 1,
                loading: false,
                sort,
              }))
            })
            .catch((err) => {
              log.error(
                `SEARCH artist_songs_load_failed source=${artistInfo.source} id=${currentArtistParam} type=${sort} page=${page} stage=fetch_songs reason=${err?.message ?? 'unknown'}`
              )
              toast('获取歌曲失败')
              setSongs((p) => ({ ...p, loading: false }))
            })
          return { ...prev, loading: true }
        })
      },
      [artistInfo.id, artistInfo.source]
    )

    const loadAlbums = useCallback(
      (page, isRefresh = false) => {
        const currentApi = getApi(artistInfo.source)
        const currentArtistParam = getArtistParam(artistInfo)

        const cacheKey = `${currentArtistParam}_albums_${page}`

        const cachedData = getArtistCache(cacheKey)
        if (!isRefresh && cachedData) {
          setAlbums((p) => ({
            ...p,
            list: page === 1 ? cachedData.hotAlbums : [...p.list, ...cachedData.hotAlbums],
            hasMore: cachedData.hasMore,
            page: page + 1,
            loading: false,
          }))
          return
        }

        setAlbums((prev) => {
          if (!isRefresh && (prev.loading || !prev.hasMore)) {
            return prev
          }
          const offset = (page - 1) * ALBUM_LIMIT
          currentApi
            .getAlbums(currentArtistParam, ALBUM_LIMIT, offset)
            .then((data) => {
              setArtistCache(cacheKey, { hotAlbums: data.hotAlbums, hasMore: data.hasMore })

              setAlbums((p) => ({
                ...p,
                list: page === 1 ? data.hotAlbums : [...p.list, ...data.hotAlbums],
                hasMore: data.hasMore,
                page: page + 1,
                loading: false,
              }))
            })
            .catch((err) => {
              log.error(
                `SEARCH artist_albums_load_failed source=${artistInfo.source} id=${currentArtistParam} page=${page} stage=fetch_albums reason=${err?.message ?? 'unknown'}`
              )
              toast('获取专辑失败')
              setAlbums((p) => ({ ...p, loading: false }))
            })
          return { ...prev, loading: true }
        })
      },
      [artistInfo.id, artistInfo.source]
    )

    useEffect(() => {
      if (activeTab === 'songs') {
        if (songs.list.length === 0) loadSongs(songs.sort, 1, false)
      } else {
        if (albums.list.length === 0) loadAlbums(1, false)
      }
    }, [activeTab, artistInfo.id])

    useEffect(() => {
      if (isFirstSortEffect.current) {
        isFirstSortEffect.current = false
        return
      }
      setSongs((prev) => ({ ...prev, page: 1, list: [], hasMore: true }))
      loadSongs(songs.sort, 1, true)
    }, [songs.sort])

    const handleLoadMoreSongs = () => {
      loadSongs(songs.sort, songs.page)
    }

    const handleLoadMoreAlbums = () => {
      loadAlbums(albums.page)
    }

    const handleSortChange = (newSort) => {
      if (songs.sort === newSort) return
      const cacheKeyParam =
        artistInfo.source === 'tx' ? artistInfo.mid || artistInfo.id : artistInfo.id
      clearArtistCache(cacheKeyParam)
      setSongs((prev) => ({ ...prev, sort: newSort, list: [], page: 1, hasMore: true }))
    }

    const handleTabChange = (newTab) => {
      if (activeTab === newTab) return
      setActiveTab(newTab)
    }

    const handleRefresh = useCallback(() => {
      const refreshApi = getApi(artistInfo.source)
      const refreshParam = getArtistParam(artistInfo)

      clearArtistCache(refreshParam)

      refreshApi
        .getDetail(refreshParam)
        .then((data) => {
          setArtistDetailCache(refreshParam, data)
          setArtistDetail(data)
        })
        .catch((err) => {
          log.error(
            `SEARCH artist_detail_refresh_failed source=${artistInfo.source} id=${refreshParam} reason=${err?.message ?? 'unknown'}`
          )
          toast('刷新歌手信息失败')
        })

      if (activeTab === 'songs') {
        setSongs((prev) => ({ ...prev, page: 1, list: [], hasMore: true }))
        loadSongs(songs.sort, 1, true)
      } else {
        setAlbums((prev) => ({ ...prev, page: 1, list: [], hasMore: true }))
        loadAlbums(1, true)
      }
    }, [artistInfo.id, songs.sort, loadSongs, activeTab, loadAlbums])

    const handleAlbumViewModeChange = useCallback((mode: 'grid' | 'list') => {
      import('@/core/common').then(({ updateSetting }) => {
        updateSetting({ 'artistDetail.albumViewMode': mode })
      })
    }, [])

    const apiArtist = artistDetail?.artist
    /*
      ⚠️ 接口字段优先、导航参数兜底，但**接口的空值绝不能覆盖导航参数里的值**：
      ① 不能整块退回 `artistInfo` —— 那会把接口刚拿到的 `songNum` / `albumSize` 一起丢掉，
         控制卡就退回显示「已加载条数」（用户 2026-09-17 报的 bug）；
      ② 也不能让接口的空串盖掉 `artistInfo.name` —— QQ 的 `Info.BaseInfo.Name` 在歌手主页
         没配名字时返回空串，整页就会没有歌手名（用户 2026-09-18 报的 bug）。
         导航参数里的 `name` 必定有值（各入口都是从歌曲的 artists[0] 带过来的）。
      ③ 头像同理：接口没给图时用导航参数的 picUrl，再不行 Header 里还有按 mid 拼的 gtimg 地址。
    */
    const displayArtist = apiArtist
      ? {
          ...artistInfo,
          ...apiArtist,
          name: apiArtist.name || artistInfo.name,
          // artistInfo 的 prop 类型没声明 picUrl（导航参数里实际是有的），这里取它做兜底
          picUrl: apiArtist.picUrl || (artistInfo as any).picUrl,
        }
      : (artistInfo ?? {})

    /*
      页面底色 = 主题底 + 少量封面主色。`PageContent` 的内容层铺它，
      头部渐变（Header）也收敛到同一个色 —— 同色才不会在交界处露出硬边，
      同时底色不再是纯白，与上方渐变之间不会有肉眼可见的割裂。
    */
    const pageBaseColor = useDetailPageBaseColor(getArtistPic(displayArtist))

    const handleMultiSelectModeChange = useCallback((isMulti: boolean) => {
      setIsMultiSelectMode(isMulti)
      if (!isMulti) {
        setIsSelectAll(false)
        setSelectMode('single')
      }
    }, [])

    /**
     * ⚠️ 多选四动作都是「改父级状态」+「转发给 SongList 去驱动 OnlineList」两件事，缺一不可。
     * 只改父级状态的话：浮动栏按钮文案会变，但列表一项都不会被选中（点「全选」不出阴影）。
     * 执行侧统一在 `SongList` 的 ref 上（它才持有 OnlineList 的 ref）。
     */
    const handleSwitchSelectMode = useCallback((mode: 'single' | 'range') => {
      setSelectMode(mode)
      songListRef.current?.switchSelectMode(mode)
    }, [])

    const handleSelectAll = useCallback((isAll: boolean) => {
      setIsSelectAll(isAll)
      songListRef.current?.selectAll(isAll)
    }, [])

    const handleExitSelectMode = useCallback(() => {
      setIsMultiSelectMode(false)
      setIsSelectAll(false)
      setSelectMode('single')
      songListRef.current?.exitMultiSelectMode()
    }, [])

    return (
      <PageContent disableBackground contentBackgroundColor={pageBaseColor}>
        <View style={styles.container}>
          {/* ⚠️ 横屏保留左侧导航栏（与首页横屏一致），竖屏不渲染。
              点侧栏项先 pop 掉本页再切页，否则只改了首页当前页、被本页盖住，看起来像点了没反应 */}
          {isLandscape ? <Aside onNavigate={() => void pop(componentId)} /> : null}
          <View style={styles.contentCol}>
            {/* 返回按钮：固定浮层，始终可点；封面随列表滚动，不再常驻 */}
            <View style={[styles.backButtonWrap, { paddingTop: statusBarHeight }]} pointerEvents="box-none">
              <TouchableOpacity activeOpacity={0.8} onPress={() => void pop(componentId)} style={styles.backBtn}>
                <View style={styles.backIconBg}>
                  <Icon name="chevron-left" color="#fff" size={22} />
                </View>
              </TouchableOpacity>
            </View>

            <SongList
              componentId={componentId}
              artist={displayArtist}
              source={artistInfo.source}
              songs={songs}
              albums={albums}
              activeTab={activeTab}
              ref={songListRef as any}
              artistId={getArtistListKey(artistInfo)}
              albumViewMode={albumViewMode}
              onTabChange={handleTabChange}
              onSortChange={handleSortChange}
              onLoadMoreSongs={handleLoadMoreSongs}
              onLoadMoreAlbums={handleLoadMoreAlbums}
              onRefresh={handleRefresh}
              onAlbumViewModeChange={handleAlbumViewModeChange}
              onSongListUpdate={handleSongListUpdate}
              playingId={playerMusicInfo?.id}
              isMultiSelectMode={isMultiSelectMode}
              selectMode={selectMode}
              isSelectAll={isSelectAll}
              onSwitchSelectMode={handleSwitchSelectMode}
              /* ⚠️ 这里传的是「列表上报选中数变化 → 父级记状态」的单向回调，
                 不能传 handleSelectAll（那个是浮动栏发起、会反向驱动列表，接上会递归且破坏区间选择） */
              onSelectAll={setIsSelectAll}
              onExitSelectMode={handleExitSelectMode}
              onMultiSelectModeChange={handleMultiSelectModeChange}
            />

            {/* isHome={isLandscape}：只在横屏传，用来复用播放栏「为左侧侧栏预留 68dp」的既有逻辑；
                竖屏不传，播放栏行为与以前完全一致 */}
            <PlayerBar componentId={componentId} isHome={isLandscape} />
          </View>
          <FloatingMultiSelectBar
            visible={isMultiSelectMode}
            selectMode={selectMode}
            isSelectAll={isSelectAll}
            onSwitchMode={handleSwitchSelectMode}
            onSelectAll={handleSelectAll}
            onExitSelectMode={handleExitSelectMode}
            onDownload={() => songListRef.current?.batchDownload()}
          />
        </View>
      </PageContent>
    )
  }
)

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
  backIconBg: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
})
