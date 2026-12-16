import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import OnlineList, { type OnlineListType, type OnlineListProps } from '@/components/OnlineList'
import {
  clearListDetail,
  clearListDetailCache,
  getListDetail,
  getListDetailAll,
  setListDetail,
  setListDetailInfo,
} from '@/core/songlist'
import songlistState, { type ListDetailInfo } from '@/store/songlist/state'
import { handlePlay, playLocalList } from './listAction'
import { useListInfo } from './state'
import { type DetailInfo } from './state'
import playerState from '@/store/player/state'
import { LIST_IDS } from '@/config/constant'
import listState from '@/store/list/state'
import { getListMusics } from '@/core/list'
import { useKgSubscribedPlaylists, useTxSubscribedPlaylists, useWySubscribedPlaylists } from '@/store/user/hook'
import { isOwnFavoriteList } from '@/core/platformPlaylists'
import { capturePlaylistAccount } from '@/core/platformPlaylistSession'
import { log } from '@/utils/log'
import { logListHead } from '@/utils/debugLog'
import { toast } from '@/utils/tools'
import { filterOnlineList } from '@/utils/listSearch'
import { getActiveNavId, registerListLocator, scrollWhenReady } from '@/core/listLocator'
import { useSettingValue } from '@/store/setting/hook'

export interface PlaylistLoader {
  getPage: (page: number, isRefresh?: boolean) => Promise<ListDetailInfo>
  getAll: () => Promise<LX.Music.MusicInfoOnline[]>
}

export interface MusicListProps {
  componentId: string
  isCreator: boolean
  onListUpdate: OnlineListProps['onListUpdate']
  playingId: string | null
  searchText: string
  isFuzzySearch: boolean
  ListHeaderComponent?: OnlineListProps['ListHeaderComponent']
  useLocalData?: boolean
  loader?: PlaylistLoader
  /** Which setting decides whether a pressed song joins the whole list into the play list. */
  playListContext?: 'playlist' | 'leaderboard'
  /** Rendered as an in-page overlay, so the host nav page owns it. */
  isOverlay?: boolean
  onChangePosition?: OnlineListProps['onChangePosition']
  onToggleSource?: OnlineListProps['onToggleSource']
}

export interface MusicListType {
  loadList: (source: LX.OnlineSource, listId: string, isRefresh?: boolean, reuseDetail?: boolean) => Promise<DetailInfo>
  loadLocalList: (musics: LX.Music.MusicInfoOnline[]) => DetailInfo
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void
  scrollToTop: (animated?: boolean) => void
  addSongToList: (rawSong: any) => void
  exitMultiSelectMode: () => void
  enterMultiSelectMode: () => void
  addAllToSheet: () => void
  batchDownload: () => void
}

export default forwardRef<MusicListType, MusicListProps>(
  (
    {
      componentId,
      isCreator,
      playingId,
      searchText,
      isFuzzySearch,
      ListHeaderComponent,
      useLocalData,
      loader,
      playListContext = 'playlist',
      isOverlay,
      onChangePosition,
      onToggleSource,
    },
    ref
  ) => {
    const listRef = useRef<OnlineListType>(null)
    const isUnmountedRef = useRef(false)
    const info = useListInfo()
    const clickPlaylistAdd = useSettingValue('list.isClickPlaylistAdd')
    const clickLeaderboardAdd = useSettingValue('list.isClickLeaderboardAdd')
    const playListOnPress =
      playListContext === 'leaderboard' ? clickLeaderboardAdd : clickPlaylistAdd
    const fetchPage = useCallback(
      (page: number, isRefresh = false, reuseDetail = false) =>
        loader
          ? loader.getPage(page, isRefresh)
          : getListDetail(info.id, info.source, page, isRefresh && !reuseDetail),
      [loader, info.id, info.source]
    )
    const fetchAll = useCallback(
      () => (loader ? loader.getAll() : getListDetailAll(info.source, info.id)),
      [loader, info.source, info.id]
    )
    const txPlaylists = useTxSubscribedPlaylists()
    useWySubscribedPlaylists()
    useKgSubscribedPlaylists()
    useSettingValue(
      info.source === 'wy' ? 'common.wy_cookie' : info.source === 'kg' ? 'common.kg_cookie' : 'common.tx_cookie'
    )
    const heartSource = info.source === 'wy' || info.source === 'tx' || info.source === 'kg' ? info.source : null
    const favoriteRowsSource =
      !useLocalData && heartSource && isOwnFavoriteList(capturePlaylistAccount(heartSource), `${heartSource}__${info.id}`)
        ? heartSource
        : undefined
    const txId = 'tx__' + info.id.replace(/^tx__/, '')
    const txIsUserCreated =
      info.source === 'tx' && txPlaylists.some((p) => p.id === txId && !p.isCollected)
    const [kgIsUserCreated, setKgIsUserCreated] = useState(false)
    const fullListRef = useRef<LX.Music.MusicInfoOnline[]>([])

    const fullLoadRef = useRef<Promise<LX.Music.MusicInfoOnline[]> | null>(null)

    const fullLoadedRef = useRef(false)

    const searchTextRef = useRef(searchText)
    searchTextRef.current = searchText

    const filterList = filterOnlineList

    const isFullLoaded = useCallback(() => {
      if (useLocalData || fullLoadedRef.current) return true
      const total = songlistState.listDetailInfo.total
      return total > 0 && fullListRef.current.length >= total
    }, [useLocalData])

    const ensureFullList = useCallback(() => {
      if (isFullLoaded()) return Promise.resolve(fullListRef.current)
      if (fullLoadRef.current) return fullLoadRef.current
      const task = fetchAll()
        .then((list) => {
          fullListRef.current = list
          songlistState.listDetailInfo.list = list
          songlistState.listDetailInfo.total = list.length
          fullLoadedRef.current = true
          listRef.current?.setStatus('end')
          /*
            2026-11-05: after loading the full list it must be **set on the list itself**.
            Otherwise "select all" picks 45 ids while the UI renders 30 rows, the next
            `onListUpdate` runs `pruneSelection` and drops the 15 invisible ids, and the user
            sees "I selected everything and still only 30 songs".
          */
          if (!searchTextRef.current.trim()) {
            requestAnimationFrame(() => listRef.current?.setList(list))
          }
          return list
        })
        .finally(() => {
          fullLoadRef.current = null
        })
      fullLoadRef.current = task
      return task
    }, [isFullLoaded, fetchAll])

    useEffect(() => {
      if (!fullListRef.current.length) return
      const text = searchText.trim()
      if (!text) {
        listRef.current?.setList(fullListRef.current)
        if (isFullLoaded()) listRef.current?.setStatus('end')
        return
      }
      listRef.current?.setList(filterList(fullListRef.current, text, isFuzzySearch))
      if (isFullLoaded()) return
      void ensureFullList()
        .then((all) => {
          if (searchTextRef.current.trim() !== text) return
          listRef.current?.setList(filterList(all, text, isFuzzySearch))
        })
        .catch(() => {})
    }, [searchText, isFuzzySearch, filterList, isFullLoaded, ensureFullList])

    useEffect(() => {
      if (info.source === 'kg') {
        setKgIsUserCreated(true)
      } else {
        setKgIsUserCreated(false)
      }
    }, [info.source, info.id])

    const finalIsCreator =
      info.source === 'tx' ? txIsUserCreated : info.source === 'kg' ? kgIsUserCreated : isCreator

    const locateKey = useLocalData ? info.id : `${info.source}__${info.id}`

    useEffect(() => {
      /** The play queue holds the whole playlist while this page may only have its first page. */
      const fillFromQueue = () => {
        const currentList = songlistState.listDetailInfo.list
        void getListMusics(LIST_IDS.TEMP).then((fullList) => {
          if (fullList.length <= currentList.length) return
          const castedList = fullList as LX.Music.MusicInfoOnline[]
          if (!castedList.length || !currentList.length) return
          if (castedList[0].id !== currentList[0].id) return
          songlistState.listDetailInfo.list = castedList
          fullListRef.current = castedList
          listRef.current?.setList(castedList)
        })
      }

      /*
        A list rebuilt by a long-press is still loading its first page when the scroll is
        dispatched, so keep polling for the song instead of giving up on the first try.
      */
      const scrollToPlaying = (musicInfo: LX.Music.MusicInfo) => {
        const contains = () => !!listRef.current?.getList()?.some((m) => m.id === musicInfo.id)
        if (!contains()) fillFromQueue()
        return scrollWhenReady(
          () => listRef.current?.getList() ?? [],
          (target) => listRef.current?.scrollToInfo(target as LX.Music.MusicInfoOnline),
          musicInfo
        )
      }

      return registerListLocator(locateKey, {
        navId: isOverlay ? getActiveNavId() : undefined,
        priority: isOverlay ? 5 : 10,
        scroll: scrollToPlaying,
      })
    }, [locateKey, isOverlay])

    const createDetailInfo = useCallback(
      (detail: typeof songlistState.listDetailInfo.info): DetailInfo => {
        /*
          This slot is shared by every list page, so it can still describe the playlist that
          was opened before this one (`Mylist` also writes it for local / preview lists).
          Leaking it into this page made a playlist show the previous playlist's cover, name
          and description - the "covers are scrambled" report.
        */
        const store = songlistState.listDetailInfo
        const own = String(store.id) === String(info.id)
        const imgUrl = info.img || (own ? store.info.img : '') || ''
        return {
          name: (info.name || (own ? store.info.name : '')) ?? '',
          desc: (own ? store.info.desc : '') || info.desc || '',
          playCount: info.play_count ?? (own ? store.info.play_count : '') ?? '',
          imgUrl,
          userId: info.userId || (own ? store.info.userId : undefined),
          total: (own ? store.total : 0) || Number(info.total) || 0,
          author: (own ? store.info.author : '') || '',
          authorAvatar: (own ? store.info.authorAvatar : '') || '',
        }
      },
      [info]
    )

    useImperativeHandle(
      ref,
      () => ({
        async loadList(source, id, isRefresh = false, reuseDetail = false) {
          const listDetailInfo = songlistState.listDetailInfo

          if (
            !isRefresh &&
            listDetailInfo.id === id &&
            listDetailInfo.source === source &&
            listDetailInfo.list.length
          ) {
            logListHead(
              'store_cache_hit (display_order)',
              listDetailInfo.list,
              `source=${source} id=${id} isRefresh=${isRefresh}`
            )
            requestAnimationFrame(() => {
              fullListRef.current = listDetailInfo.list
              listRef.current?.setList(listDetailInfo.list)
            })
            /*
              2026-11-05 user requirement: an **online playlist (QQ / NetEase / KuGou)** in
              "My" refreshes silently every time it is opened. Show the cache first so the screen
              is never empty, refetch page 1 in the background, and on success swap in the new
              songs quietly; on failure keep what is on screen and tell the user.
            */
            if (source === 'wy' || source === 'tx' || source === 'kg') {
              void fetchPage(1, true)
                .then((fresh) => {
                  if (isUnmountedRef.current) return
                  const result = setListDetail(fresh, id, 1)
                  const list = result.list
                  // A confirmed empty QQ playlist must replace songs from the cache.
                  if (!list.length && (source !== 'tx' || fresh.total !== 0)) return
                  // While a search is active, do not replace the results: the search list
                  // recomputes itself from what is already loaded.
                  const filtered = searchText.trim() ? filterList(list, searchText) : list
                  requestAnimationFrame(() => {
                    fullListRef.current = list
                    listRef.current?.setList(filtered)
                    if (!list.length) listRef.current?.setStatus('end')
                  })
                  console.log(
                    `[LIST][silent_refresh] ok source=${source} id=${id} count=${list.length}`
                  )
                })
                .catch((err: any) => {
                  if (isUnmountedRef.current) return
                  console.warn(
                    `[LIST][silent_refresh] failed source=${source} id=${id} reason=${
                      err?.message ?? err
                    }`
                  )
                  toast('歌单更新失败，当前显示的是缓存内容')
                })
            }
            return Promise.resolve(createDetailInfo(listDetailInfo.info))
          }

          listRef.current?.setStatus('loading')
          const page = 1

          fullLoadedRef.current = false
          fullLoadRef.current = null
          setListDetailInfo(info.source, info.id)
          return fetchPage(page, isRefresh, reuseDetail)
            .then((listDetail) => {
              const result = setListDetail(listDetail, id, page)
              const detailInfoResult = createDetailInfo(result.info)
              if (isUnmountedRef.current) return detailInfoResult
              const filtered = searchText.trim() ? filterList(result.list, searchText) : result.list
              requestAnimationFrame(() => {
                fullListRef.current = result.list
                listRef.current?.setList(filtered)
                listRef.current?.setStatus(
                  songlistState.listDetailInfo.maxPage <= page ? 'end' : 'idle'
                )
              })
              return createDetailInfo(result.info)
            })
            .catch((err) => {
              if (global.lx.isEnableLog)
                log.error(
                  `SEARCH list_load_failed source=${source} listId=${id} page=${page} stage=fetch_page reason=${err?.message ?? 'unknown'}`
                )
              console.error(
                `[LIST][detail] load_list_failed source=${source} id=${id} isRefresh=${isRefresh} name=${
                  err?.name
                } message=${err?.message} stack=${err?.stack}`,
                err instanceof Error ? err.message : err
              )
              if (songlistState.listDetailInfo.list.length && page === 1) clearListDetail()
              listRef.current?.setStatus('error')
              throw err
            })
        },
        loadLocalList(musics) {
          const listDetailInfo = songlistState.listDetailInfo
          logListHead(
            'loadLocalList feed',
            musics,
            `store.id=${listDetailInfo.id} store.total=${listDetailInfo.total}`
          )
          fullListRef.current = musics
          songlistState.listDetailInfo.total = musics.length
          const filtered = searchText.trim()
            ? filterList(musics, searchText, isFuzzySearch)
            : musics
          listRef.current?.setList(filtered)
          listRef.current?.setStatus('end')
          return createDetailInfo(listDetailInfo.info)
        },
        scrollToInfo(targetInfo) {
          const currentList = songlistState.listDetailInfo.list
          if (currentList.some((s) => s.id === targetInfo.id)) {
            listRef.current?.scrollToInfo(targetInfo)
            return
          }

          const currentListId = `${songlistState.listDetailInfo.source}__${songlistState.listDetailInfo.id}`
          let playingListId = playerState.playMusicInfo.listId
          if (playingListId === LIST_IDS.TEMP) playingListId = listState.tempListMeta.id

          if (playingListId === currentListId) {
            void getListMusics(LIST_IDS.TEMP).then((fullList) => {
              const castedList = fullList as LX.Music.MusicInfoOnline[]
              if (castedList.some((s) => s.id === targetInfo.id)) {
                songlistState.listDetailInfo.list = castedList
                fullListRef.current = castedList
                const filtered = filterList(castedList, searchText)
                listRef.current?.setList(filtered)
                setTimeout(() => {
                  listRef.current?.scrollToInfo(targetInfo)
                }, 200)
              }
            })
          }
        },
        scrollToTop(animated = false) {
          listRef.current?.scrollToTop(animated)
        },
        addSongToList(rawSong: any) {
          const { decodeName } = require('@/utils/index')
          const song: LX.Music.MusicInfoOnline = {
            id: `kg__${rawSong.hash || rawSong.audio_id}`,
            name: decodeName(rawSong.name || rawSong.songname || '').replace(/\.mp3$/i, ''),
            singer: decodeName(
              rawSong.singerinfo?.map((s: any) => s.name).join('、') || rawSong.singername || ''
            ),
            albumName: decodeName(rawSong.album_name || ''),
            albumId: String(rawSong.album_id || ''),
            songmid: String(rawSong.audio_id || rawSong.hash || ''),
            source: 'kg',
            interval: rawSong.duration ? rawSong.duration + 's' : '',
            img: rawSong.cover ? rawSong.cover.replace('{size}', '400') : '',
            hash: rawSong.hash || '',
            mixsongid: rawSong.mixsongid || 0,
            fileId: rawSong.fileid || 0,
          } as any
          const currentList = [...songlistState.listDetailInfo.list]
          if (!currentList.some((s) => s.id === song.id)) {
            currentList.push(song)
            songlistState.listDetailInfo.list = currentList
            songlistState.listDetailInfo.total = currentList.length
            fullListRef.current = currentList
            const filtered = filterList(currentList, searchText)
            listRef.current?.setList(filtered)
          }
        },
        exitMultiSelectMode() {
          listRef.current?.exitMultiSelectMode()
        },
        enterMultiSelectMode() {
          listRef.current?.enterMultiSelectMode()
        },
        async addAllToSheet() {
          try {
            if (!isFullLoaded()) toast('正在获取完整歌单…')
            const fullList = await ensureFullList()
            if (!fullList.length) {
              toast('歌单为空')
              return
            }
            listRef.current?.addAllToSheet(fullList)
          } catch (err: any) {
            toast(`获取完整歌单失败: ${err?.message ?? err}`)
          }
        },
        batchDownload() {
          listRef.current?.batchDownload()
        },
      }),
      [info.source, info.id, searchText, isFuzzySearch, useLocalData]
    )

    useEffect(() => {
      isUnmountedRef.current = false
      return () => {
        isUnmountedRef.current = true
      }
    }, [])

    const handlePlayList: OnlineListProps['onPlayList'] = (index) => {
      const listDetailInfo = songlistState.listDetailInfo
      const clicked = listDetailInfo.list[index]
      const fullList = fullListRef.current
      const fullIndex = clicked ? fullList.findIndex((m) => m.id === clicked.id) : -1
      const playIndex = fullIndex > -1 ? fullIndex : index
      console.log(
        `[LIST][detail][play_index_map] search=${searchText.trim() ? 'Y' : 'N'} clicked_index=${index} clicked="${clicked?.name}" full_index=${fullIndex} play_index=${playIndex}`
      )

      if (useLocalData) {
        void playLocalList(
          listDetailInfo.id,
          fullList.length ? fullList : listDetailInfo.list,
          playIndex
        )
        return
      }
      void handlePlay(
        listDetailInfo.id,
        listDetailInfo.source,
        fullList.length ? fullList : listDetailInfo.list,
        playIndex
      )
    }

    const handleRefresh: OnlineListProps['onRefresh'] = () => {
      if (useLocalData) return
      const page = 1
      fullLoadedRef.current = false
      fullLoadRef.current = null
      listRef.current?.setStatus('refreshing')
      const source = info.source
      const id = info.id
      console.log(`[LIST][detail] pull_to_refresh source=${source} id=${id} page=${page}`)
      fetchPage(page, true)
        .then((listDetail) => {
          const result = setListDetail(listDetail, id, page)
          if (isUnmountedRef.current) return
          logListHead(
            'refresh_done (display_order)',
            result.list,
            `source=${source} id=${id} page=${page} maxPage=${result.maxPage}`
          )
          fullListRef.current = result.list
          const filtered = filterList(result.list, searchText)
          listRef.current?.setList(filtered)
          listRef.current?.setStatus(result.maxPage <= page ? 'end' : 'idle')
        })
        .catch((err) => {
          console.error(
            `[LIST][detail] refresh_failed id=${id} source=${source} page=${page} name=${err?.name} message=${err?.message} stack=${err?.stack}`,
            err instanceof Error ? err.message : err
          )
          if (songlistState.listDetailInfo.list.length && page == 1) clearListDetail()
          listRef.current?.setStatus('error')
        })
    }

    const handleLoadMore: OnlineListProps['onLoadMore'] = () => {
      if (useLocalData) return
      listRef.current?.setStatus('loading')
      const source = info.source
      const id = info.id
      const storeIsThisList =
        songlistState.listDetailInfo.source === source && songlistState.listDetailInfo.id === id
      const loadedCount = storeIsThisList ? songlistState.listDetailInfo.list.length : 0
      const page = loadedCount ? songlistState.listDetailInfo.page + 1 : 1
      console.log(
        `[LIST][detail] load_more_or_retry source=${source} id=${id} page=${page} loaded=${loadedCount} store_is_this_list=${storeIsThisList}`
      )
      fetchPage(page)
        .then((listDetail) => {
          const result = setListDetail(listDetail, id, page)
          if (isUnmountedRef.current) return
          if (page === 1) {
            fullListRef.current = [...result.list]
          } else {
            const existingIds = new Set(fullListRef.current.map((m) => m.id))
            const newSongs = result.list.filter((m) => !existingIds.has(m.id))
            fullListRef.current = [...fullListRef.current, ...newSongs]
          }
          const filtered = searchText.trim()
            ? filterList(fullListRef.current, searchText)
            : fullListRef.current
          logListHead(
            'load_more_done (display_order)',
            fullListRef.current,
            `source=${source} id=${id} page=${page} maxPage=${result.maxPage}`
          )
          listRef.current?.setList(filtered)
          listRef.current?.setStatus(result.maxPage <= page ? 'end' : 'idle')
        })
        .catch((err) => {
          console.error(
            `[LIST][detail] load_more_or_retry_failed id=${id} source=${source} page=${page} loaded=${
              fullListRef.current.length
            } name=${err?.name} message=${err?.message} stack=${err?.stack}`,
            err instanceof Error ? err.message : err
          )
          if (songlistState.listDetailInfo.list.length && page == 1) clearListDetail()
          listRef.current?.setStatus('error')
        })
    }

    const handleFavoriteRemoved = useCallback((item: LX.Music.MusicInfoOnline) => {
      if (isUnmountedRef.current) return
      const list = fullListRef.current.filter((entry) => entry.id !== item.id)
      if (list.length === fullListRef.current.length) return
      fullListRef.current = list
      clearListDetailCache(info.source, info.id)
      const text = searchTextRef.current.trim()
      listRef.current?.setList(text ? filterList(list, text, isFuzzySearch) : list)
      const detail = songlistState.listDetailInfo
      if (detail.source === info.source && detail.id === info.id) {
        detail.list = list
        detail.total = Math.max(0, detail.total - 1)
      }
    }, [info.id, info.source, isFuzzySearch])

    const handleListUpdate = useCallback((newList: LX.Music.MusicInfoOnline[]) => {
      if (isUnmountedRef.current) return
      songlistState.listDetailInfo.list = newList
    }, [])

    return (
      <OnlineList
        componentId={componentId}
        ref={listRef}
        onPlayList={handlePlayList}
        onRefresh={handleRefresh}
        onLoadMore={handleLoadMore}
        onListUpdate={handleListUpdate}
        onFavoriteRemoved={handleFavoriteRemoved}
        favoriteRowsSource={favoriteRowsSource}
        listId={locateKey}
        locateListId={locateKey}
        isCreator={finalIsCreator}
        playingId={playingId}
        playListOnPress={playListOnPress}
        useLocalData={useLocalData}
        ListHeaderComponent={ListHeaderComponent}
        selectionActionsInHeader
        /*
          2026-11-05: "select all" has to select the **whole playlist**, not just the pages
          already loaded (a 545-song list could only reach 30). The existing `ensureFullList`
          (the one shared with search and add-to-playlist) is handed to the list, so select-all
          pulls everything first and then selects.
        */
        onEnsureAll={ensureFullList}
        onChangePosition={onChangePosition}
        onToggleSource={onToggleSource}
        variant="card"
        showIndex
      />
    )
  }
)
