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
import { COMPONENT_IDS } from '@/config/constant.ts'
import { useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import HeroWashBackground from '@/screens/SonglistDetail/components/HeroWashBackground'
import { useTheme } from '@/store/theme/hook'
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

  const { width: winWidth, height: winHeight } = useWindowSize()
  const isLandscape = winWidth > winHeight

  const source = albumInfo.source
  const albumParam = source === 'tx' ? albumInfo.mid : albumInfo.id
  const albumId = albumInfo.mid || albumInfo.id
  const playListId = `album_${albumId}`
  const txNumericAlbumId = albumDetail.info?.numericAlbumId ?? albumInfo.numericAlbumId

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

  /**
   * 边加载边显示：先请求第 1 页立刻上屏，然后后台逐页追加。
   *
   * ⚠️ 2026-11-08 用户：酷狗 692 首的专辑一次性循环拉全要等很久，要求“边加载边显示”。
   * 支持分页的平台（有 `getAlbumDetail(id, page, limit)`，目前是酷狗）走渐进式；
   * 其它平台（网易 / QQ 一次返回全部）直接一次性显示。
   */
  const loadAlbumProgressive = useCallback(
    async (refresh: boolean) => {
      const api: any = getApi(source)
      /*
        ⚠️ 只能用平台自己声明的 `supportsPaging` 判断。
        原来按 `typeof api.getAlbumDetail === 'function'` 判断，QQ 的
        `getAlbumDetail(albumMid, retryNum)` 名字一样但签名不同 → 被误判成分页接口 →
        返回的是专辑信息对象（没有 list）→ 列表为空、直接显示“到底啦”。
      */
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
        // 兜底：分页接口没给出数组（平台改过签名 / 返回异常）→ 退回一次性取全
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

        // 后台继续拉剩余页，每页拿到就追加显示
        let page = 2
        while (total > 0 ? all.length < total : true) {
          if (page > 50) break
          // 后续页不需要再拉专辑信息，少一半请求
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
        log.info(`ALBUM progressive_done source=${source} id=${albumParam} loaded=${all.length} total=${total}`)
      } catch (err: any) {
        log.error(
          `SEARCH album_detail_${refresh ? 'refresh' : 'load'}_failed source=${source} id=${albumParam} reason=${err?.message ?? 'unknown'}`
        )
        if (!fullListRef.current.length) {
          toast(refresh ? '刷新专辑信息失败' : '获取专辑信息失败')
          listRef.current?.setStatus('error')
        } else {
          // 已经显示了部分内容：保留现状，只提示后续失败
          listRef.current?.setStatus('end')
          toast('部分歌曲加载失败')
        }
      }
    },
    [albumParam, source]
  )

  useEffect(() => {
    setComponentId(COMPONENT_IDS.ALBUM_DETAIL_SCREEN, componentId)
    listRef.current?.setStatus('loading')
    void loadAlbumProgressive(false)
  }, [componentId, albumParam, source, loadAlbumProgressive])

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
      /*
        ⚠️ 2026-11-08：原来优先用 `list.length`，等于把“已加载数量”当成“专辑总曲目数”，
        692 首的专辑只加载到 100 首时标题就显示 100。改为以接口给的总数为准。
      */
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
