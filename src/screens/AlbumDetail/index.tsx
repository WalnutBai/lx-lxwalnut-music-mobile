import { commitPlatformWrite } from '@/core/platformPlaylists'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Header, { type AlbumArtistItem, type AlbumDetailInfo } from './Header'
import DetailTopBar from '@/components/DetailTopBar'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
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
import { COMPONENT_IDS } from '@/config/constant.ts'
import { useStatusbarHeight } from '@/store/common/hook'
import { useHorizontalMode } from '@/utils/hooks'
import HeroWashBackground from '@/screens/SonglistDetail/components/HeroWashBackground'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useMyList } from '@/store/list/hook'
import { useI18n } from '@/lang'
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
import { registerListLocator, scrollWhenReady } from '@/core/listLocator'
import { useLocalLibrary } from '@/screens/Home/Views/LocalMusic/store'
import { filterLocalSongs, playSongs } from '@/screens/Home/Views/LocalMusic/utils'
import { useLocalCover } from '@/screens/Home/Views/LocalMusic/components/useLocalCover'
import LocalSongsList from '@/screens/Home/Views/LocalMusic/components/LocalSongsList'
import type { LocalSong } from '@/screens/Home/Views/LocalMusic/types'

const getApi = (source: string) => {
  if (source === 'tx') return txApi
  if (source === 'kg') return kgApi
  return wyApi
}

export default memo(({ componentId, albumInfo }: { componentId: string; albumInfo: any }) => {
  const theme = useTheme()
  const surface = useSurface()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const listRef = useRef<OnlineListType>(null)
  const playerMusicInfo = usePlayerMusicInfo()
  const myList = useMyList()
  const [albumDetail, setAlbumDetail] = useState<{
    info: any
    list: LX.Music.MusicInfoOnline[]
  }>({ info: null, list: [] })
  const fullListRef = useRef<LX.Music.MusicInfoOnline[]>([])
  const [searchText, setSearchText] = useState('')
  const [isFuzzySearch, setIsFuzzySearch] = useState(true)
  const [showSearchBar, setShowSearchBar] = useState(false)

  const isLandscape = useHorizontalMode()

  const source = albumInfo.source
  const isLocal = source === 'local'
  const albumParam = source === 'tx' ? albumInfo.mid : albumInfo.id
  const albumId = albumInfo.mid || albumInfo.id
  const playListId = `album_${albumId}`
  const txNumericAlbumId = albumDetail.info?.numericAlbumId ?? albumInfo.numericAlbumId

  const localLibrary = useLocalLibrary()
  const localAlbumSongs = useMemo<LocalSong[]>(() => {
    if (!isLocal) return []
    const key = String(albumInfo.albumKey ?? albumInfo.id ?? albumInfo.mid ?? '')
    const songs = localLibrary?.songs ?? []
    if (!key) return songs
    return songs.filter((song) => song.albumKey === key)
  }, [isLocal, localLibrary, albumInfo.albumKey, albumInfo.id, albumInfo.mid])
  const localCover = useLocalCover(
    localAlbumSongs[0]?.path,
    localAlbumSongs[0]?.picUrl || albumInfo.picUrl
  )
  const localDisplayed = useMemo(
    () => filterLocalSongs(localAlbumSongs, searchText, isFuzzySearch),
    [localAlbumSongs, searchText, isFuzzySearch]
  )

  const supportsOnlineCollect = source === 'wy' || source === 'tx'

  const isWySubscribed = useIsWyAlbumSubscribed(albumInfo.id)
  const isTxSubscribed = useIsTxAlbumSubscribed(txNumericAlbumId)
  const isSubscribed = source === 'tx' ? isTxSubscribed : isWySubscribed

  const isCollected = useMemo(() => {
    const collected = findCollectedAlbum(albumId, source)
    return !!collected && myList.some((l) => l.id === collected.id)
  }, [myList, albumId, source])

  useEffect(() => {
    return registerListLocator(playListId, {
      priority: 10,
      scroll: (musicInfo) =>
        scrollWhenReady(
          () => listRef.current?.getList(),
          (info) => listRef.current?.scrollToInfo(info as LX.Music.MusicInfoOnline),
          musicInfo
        ),
    })
  }, [playListId])

  const loadAlbumProgressive = useCallback(
    async (refresh: boolean) => {
      const api: any = getApi(source)
      const supportsPaging = api.supportsPaging === true

      const applyFirst = (data: any) => {
        const list = data.list ?? []
        fullListRef.current = list
        setAlbumDetail(data)
        listRef.current?.setList(list)
        return list
      }

      try {
        if (!supportsPaging) {
          const data = await api.getAlbum(albumParam)
          applyFirst(data)
          listRef.current?.setStatus('end')
          return
        }

        const PAGE_SIZE = 200
        const first = await api.getAlbumDetail(albumParam, 1, PAGE_SIZE)
        if (!Array.isArray(first?.list)) {
          const data = await api.getAlbum(albumParam)
          applyFirst(data)
          listRef.current?.setStatus('end')
          return
        }
        const total = Number(first.total) || 0
        let all = applyFirst({
          list: first.list ?? [],
          info: {
            ...(first.info ?? {}),
            id: albumParam,
            source,
            size: total || (first.list?.length ?? 0),
          },
        })
        listRef.current?.setStatus(total > all.length ? 'idle' : 'end')

        let page = 2
        while (total > 0 ? all.length < total : true) {
          if (page > 50) break
          const data = await api.getAlbumDetail(albumParam, page, PAGE_SIZE, false)
          const list = data.list ?? []
          if (!list.length) break
          all = all.concat(list)
          fullListRef.current = all
          listRef.current?.setList(list, true)
          setAlbumDetail((prev: any) => ({ ...prev, list: all }))
          if (total > 0 && all.length >= total) break
          page++
        }
        listRef.current?.setStatus('end')
        log.info(
          `ALBUM progressive_done source=${source} id=${albumParam} loaded=${all.length} total=${total}`
        )
      } catch (err: any) {
        log.error(
          `SEARCH album_detail_${refresh ? 'refresh' : 'load'}_failed source=${source} id=${albumParam} reason=${err?.message ?? 'unknown'}`
        )
        if (!fullListRef.current.length) {
          toast(refresh ? '刷新专辑信息失败' : '获取专辑信息失败')
          listRef.current?.setStatus('error')
        } else {
          listRef.current?.setStatus('end')
          toast('部分歌曲加载失败')
        }
      }
    },
    [albumParam, source]
  )

  useEffect(() => {
    setComponentId(COMPONENT_IDS.ALBUM_DETAIL_SCREEN, componentId)
    if (isLocal) return
    listRef.current?.setStatus('loading')
    void loadAlbumProgressive(false)
  }, [componentId, albumParam, source, loadAlbumProgressive, isLocal])

  const onRefresh = useCallback(() => {
    listRef.current?.setStatus('refreshing')
    void loadAlbumProgressive(true)
  }, [loadAlbumProgressive])

  const getDisplayedList = useCallback(() => {
    const displayed = listRef.current?.getList()
    return displayed?.length ? displayed : fullListRef.current
  }, [])

  const handlePlayList = useCallback(
    (index: number) => {
      const list = getDisplayedList()
      if (!list.length) {
        log.warn(
          `PLAYER play_skipped source=${albumInfo.source} id=${albumInfo.id} reason=empty_result action=ignore`
        )
        return
      }
      void playOnlineList(playListId, list, index)
    },
    [getDisplayedList, playListId, albumInfo.id, albumInfo.source]
  )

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
    if (searchTextRef.current.trim()) return
    fullListRef.current = newList
    setAlbumDetail((prev) => ({
      ...prev,
      list: newList,
    }))
  }, [])

  const toggleSubscribe = useCallback(() => {
    if (source === 'tx') {
      const numericId = txNumericAlbumId
      if (!numericId) {
        toast('正在加载专辑信息，请稍后...')
        return
      }
      const newSubState = !isTxSubscribed
      const account = capturePlaylistAccount('tx')
      txUserApi
        .favAlbum(numericId, newSubState)
        .then(() => {
          if (!commitPlatformWrite(account, 'albums')) return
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
          if (isCurrentPlaylistAccount(account)) toast(`操作失败: ${err.message}`)
        })
      return
    }

    if (!albumInfo.id) {
      toast('正在加载专辑信息，请稍后...')
      return
    }
    const newSubState = !isSubscribed
    const account = capturePlaylistAccount('wy')
    wyUserApi
      .subAlbum(String(albumInfo.id), newSubState, account)
      .then(() => {
        if (!commitPlatformWrite(account, 'albums')) return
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
        if (isCurrentPlaylistAccount(account)) toast(`操作失败: ${err.message}`)
      })
  }, [source, albumInfo, txNumericAlbumId, isTxSubscribed, isSubscribed])

  const handleCollect = useCallback(() => {
    void handleCollectAlbum({
      albumId,
      source,
      name: albumInfo.name || '未命名专辑',
      list: fullListRef.current,
    })
  }, [albumId, source, albumInfo.name])

  const handleSearchTextChanged = useCallback((text: string) => {
    listRef.current?.exitMultiSelectMode()
    setSearchText(text)
  }, [])

  const handleToggleSearch = useCallback(() => {
    setShowSearchBar((prev) => {
      if (prev) {
        setSearchText('')
        setIsFuzzySearch(true)
      } else {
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

  const handleBatchOperate = useCallback(() => {
    listRef.current?.enterMultiSelectMode()
  }, [])

  const displayAlbumInfo = useMemo(() => {
    const info = {
      ...albumInfo,
      ...(albumDetail.info || {}),
      publishTime: albumDetail.info?.publishTime || albumInfo.publishTime || '',
      total: albumDetail.info?.total || albumDetail.info?.size || albumDetail.list.length,
    }
    return info
  }, [albumInfo, albumDetail.info, albumDetail.list])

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
        : raw.author
          ? [{ name: String(raw.author) }]
          : []
    return {
      name: raw.name || '',
      picUrl: raw.picUrl || raw.img || '',
      publishTime: raw.publishTime || '',
      desc: raw.description || raw.desc || '',
      total: raw.total || raw.size || fullListRef.current.length || 0,
      artists,
      source: String(raw.source || ''),
    }
  }, [displayAlbumInfo, albumDetail.list])

  const ListHeaderComponent = useMemo(
    () => (
      <Header
        detailInfo={detailInfo}
        componentId={componentId}
        collectMode={supportsOnlineCollect ? 'online' : 'local'}
        /*
          2026-11-05 user requirement: collecting an album goes through the **platform API**,
          the same way playlists and artists do: NetEase `weapi/album/sub|unsub`, QQ its own
          subscribe endpoint, and other platforms offer no collect at all (button not
          rendered). The left button used to be "collect into my local list"; it is platform
          collect now, and the heart on the right is gone.
        */
        isCollected={isSubscribed}
        collectLabel={t(isSubscribed ? 'update_album' : 'collect_album')}
        onCollect={supportsOnlineCollect ? toggleSubscribe : undefined}
        isSubscribed={isSubscribed}
        showSearchBar={showSearchBar}
        searchText={searchText}
        isFuzzySearch={isFuzzySearch}
        onToggleSearch={handleToggleSearch}
        onSearchTextChanged={handleSearchTextChanged}
        onToggleSearchMode={handleToggleSearchMode}
        onBatchOperate={handleBatchOperate}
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
      handleBatchOperate,
      handlePlayAll,
    ]
  )

  const handleLocalPlayAll = useCallback(() => {
    const list = localDisplayed.length ? localDisplayed : localAlbumSongs
    if (!list.length) {
      toast('专辑加载失败，请返回重试')
      return
    }
    void playSongs(list, 0)
  }, [localDisplayed, localAlbumSongs])

  const localHeaderInfo = useMemo<AlbumDetailInfo>(() => {
    const singers = Array.from(new Set(localAlbumSongs.map((song) => song.singer).filter(Boolean)))
    const artists: AlbumArtistItem[] = singers.map((name) => ({
      id: name,
      mid: name,
      name,
    }))
    return {
      name: albumInfo.name || localAlbumSongs[0]?.album || '',
      picUrl: localCover.pic || albumInfo.picUrl || '',
      publishTime: '',
      desc: '',
      total: localAlbumSongs.length,
      artists,
      source: 'local',
    }
  }, [localAlbumSongs, localCover.pic, albumInfo.name, albumInfo.picUrl])

  const localListHeader = useMemo(
    () => (
      <Header
        detailInfo={localHeaderInfo}
        componentId={componentId}
        collectMode="local"
        isCollected={false}
        collectLabel={t('collect_album')}
        showSearchBar={showSearchBar}
        searchText={searchText}
        isFuzzySearch={isFuzzySearch}
        onToggleSearch={handleToggleSearch}
        onSearchTextChanged={handleSearchTextChanged}
        onToggleSearchMode={handleToggleSearchMode}
        onPlayAll={handleLocalPlayAll}
      />
    ),
    [
      localHeaderInfo,
      componentId,
      t,
      showSearchBar,
      searchText,
      isFuzzySearch,
      handleToggleSearch,
      handleSearchTextChanged,
      handleToggleSearchMode,
      handleLocalPlayAll,
    ]
  )

  if (isLocal) {
    return (
      <View style={[styles.page, { backgroundColor: theme['c-page-base'] }]}>
        <HeroWashBackground pic={localHeaderInfo.picUrl} />
        <View style={styles.container}>
          {isLandscape ? <Aside onNavigate={() => void pop(componentId)} /> : null}
          <View style={styles.contentCol}>
            <DetailTopBar
              statusBarHeight={statusBarHeight}
              onBack={() => void pop(componentId)}
              search={{
                placeholder: '搜索专辑歌曲',
                value: searchText,
                onChangeText: handleSearchTextChanged,
              }}
            />
            <LocalSongsList
              songs={localDisplayed}
              ListHeaderComponent={localListHeader}
              extraData={localDisplayed.length}
            />
            <PlayerBar componentId={componentId} isHome={isLandscape} />
          </View>
        </View>
      </View>
    )
  }

  return (
    <View style={[styles.page, { backgroundColor: theme['c-page-base'] }]}>
      <HeroWashBackground pic={detailInfo.picUrl} />
      <View style={styles.container}>
        {isLandscape ? <Aside onNavigate={() => void pop(componentId)} /> : null}
        <View style={styles.contentCol}>
          <DetailTopBar
            statusBarHeight={statusBarHeight}
            onBack={() => void pop(componentId)}
            search={{
              placeholder: '搜索专辑歌曲',
              value: searchText,
              onChangeText: handleSearchTextChanged,
            }}
          />

          <OnlineList
            componentId={componentId}
            ref={listRef}
            listId="album"
            locateListId={playListId}
            playListOnPress={true}
            onPlayList={handlePlayList}
            onLoadMore={() => {}}
            onRefresh={onRefresh}
            onListUpdate={handleListUpdate}
            playingId={playerMusicInfo.id}
            ListHeaderComponent={ListHeaderComponent}
            selectionActionsInHeader
            variant="card"
            showIndex
          />
          <PlayerBar componentId={componentId} isHome={isLandscape} />
        </View>
      </View>
    </View>
  )
})

const styles = createStyle({
  page: { flex: 1 },
  container: {
    flex: 1,
    flexDirection: 'row',
    position: 'relative',
  },
  contentCol: {
    flex: 1,
  },
})
