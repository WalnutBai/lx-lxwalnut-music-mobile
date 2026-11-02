import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Header, { type AlbumArtistItem, type AlbumDetailInfo } from './Header'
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
import { COMPONENT_IDS, LIST_IDS } from '@/config/constant.ts'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import HeroWashBackground from '@/screens/SonglistDetail/components/HeroWashBackground'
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
  const fullListRef = useRef<LX.Music.MusicInfoOnline[]>([])
  const [searchText, setSearchText] = useState('')
  const [isFuzzySearch, setIsFuzzySearch] = useState(true)
  const [showSearchBar, setShowSearchBar] = useState(false)
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false)
  const [selectMode, setSelectMode] = useState<'single' | 'range'>('single')
  const [isSelectAll, setIsSelectAll] = useState(false)

  const { width: winWidth, height: winHeight } = useWindowSize()
  const isLandscape = winWidth > winHeight

  const source = albumInfo.source
  const albumParam = source === 'tx' ? albumInfo.mid : albumInfo.id
  const albumId = albumInfo.mid || albumInfo.id
  const playListId = `album_${albumId}`

  const supportsOnlineCollect = source === 'wy' || source === 'tx'

  const isWySubscribed = useIsWyAlbumSubscribed(albumInfo.id)
  const isTxSubscribed = useIsTxAlbumSubscribed(albumInfo.numericAlbumId)
  const isSubscribed = source === 'tx' ? isTxSubscribed : isWySubscribed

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
    setComponentId(COMPONENT_IDS.ALBUM_DETAIL_SCREEN, componentId)
    listRef.current?.setStatus('loading')

    const api = getApi(source)

    api
      .getAlbum(albumParam)
      .then((data) => {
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
    listRef.current?.setStatus('refreshing')

    const refreshApi = getApi(source)

    refreshApi
      .getAlbum(albumParam)
      .then((data) => {
        fullListRef.current = data.list ?? []
        setAlbumDetail(data)
        listRef.current?.setList(data.list ?? [])
        listRef.current?.setStatus('idle')
      })
      .catch((err) => {
        log.error(
          `SEARCH album_detail_refresh_failed source=${source} id=${albumParam} reason=${err?.message ?? 'unknown'}`
        )
        toast('刷新专辑信息失败')
        listRef.current?.setStatus('error')
      })
  }, [albumInfo.id, albumInfo.mid, source, albumParam])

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
        :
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
    <View style={[styles.page, { backgroundColor: theme['c-main-background'] }]}>
      <HeroWashBackground pic={detailInfo.picUrl} />
      <View style={styles.container}>
        {isLandscape ? <Aside onNavigate={() => void pop(componentId)} /> : null}
        <View style={styles.contentCol}>
          <View
            style={[styles.backButtonWrap, { paddingTop: statusBarHeight }]}
            pointerEvents="box-none"
          >
            <TouchableOpacity
              activeOpacity={0.6}
              onPress={() => void pop(componentId)}
              accessibilityRole="button"
              style={[
                styles.backBtn,
                { backgroundColor: theme['c-surface'], borderColor: theme['c-surface-border'] },
              ]}
            >
              <Icon name="chevron-left" color={theme['c-font']} size={18} />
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
            variant="card"
            showIndex
            cardStyle={{
              backgroundColor: theme['c-surface'],
              borderColor: theme['c-surface-border'],
            }}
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
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
