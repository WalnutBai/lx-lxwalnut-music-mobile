import { memo, useEffect, useRef, useState, useCallback } from 'react'
import { View, TouchableOpacity } from 'react-native'
import SongList from './SongList'
import { getArtistPic } from './Header'
import Aside from '@/screens/Home/Horizontal/Aside'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import HeroWashBackground from '@/screens/SonglistDetail/components/HeroWashBackground'
import { useTheme } from '@/store/theme/hook'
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
    const { width: winWidth, height: winHeight } = useWindowSize()
    const isLandscape = winWidth > winHeight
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
    const displayArtist = apiArtist
      ? {
          ...artistInfo,
          ...apiArtist,
          name: apiArtist.name || artistInfo.name,
          picUrl: apiArtist.picUrl || (artistInfo as any).picUrl,
        }
      : (artistInfo ?? {})

    const theme = useTheme()
    const artistPic = getArtistPic(displayArtist)

    const handleMultiSelectModeChange = useCallback((isMulti: boolean) => {
      setIsMultiSelectMode(isMulti)
      if (!isMulti) {
        setIsSelectAll(false)
        setSelectMode('single')
      }
    }, [])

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
      <View style={[styles.page, { backgroundColor: theme['c-main-background'] }]}>
        <HeroWashBackground pic={artistPic} />
        <View style={styles.container}>
          {isLandscape ? <Aside onNavigate={() => void pop(componentId)} /> : null}
          <View style={styles.contentCol}>
            <View
              style={[styles.backButtonWrap, { paddingTop: statusBarHeight }]}
              pointerEvents="box-none"
            >
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => void pop(componentId)}
                style={styles.backBtn}
              >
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
              onSelectAll={setIsSelectAll}
              onExitSelectMode={handleExitSelectMode}
              onMultiSelectModeChange={handleMultiSelectModeChange}
            />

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
      </View>
    )
  }
)

const styles = createStyle({
  page: { flex: 1 },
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
