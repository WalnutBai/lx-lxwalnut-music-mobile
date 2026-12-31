import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import OnlineList, { type OnlineListType, type OnlineListProps } from '@/components/OnlineList'
import {
  clearListDetail,
  getListDetail,
  getListDetailAll,
  getFreshPlaylistPrefix,
  getPlaylistDetailGeneration,
  needsPlaylistPageRebuild,
  setListDetail,
  setListDetailInfo,
} from '@/core/songlist'
import songlistState, { type ListDetailInfo } from '@/store/songlist/state'
import { handlePlay, playLocalList } from './listAction'
import { useListInfo } from './state'
import { type DetailInfo } from './state'
import { projectPlaylistDetail } from './detailDisplay'
import playerState from '@/store/player/state'
import { LIST_IDS } from '@/config/constant'
import listState from '@/store/list/state'
import { getListMusics } from '@/core/list'
import {
  useKgSubscribedPlaylists,
  useTxSubscribedPlaylists,
  useWySubscribedPlaylists,
} from '@/store/user/hook'
import {
  applyPlaylistTrackChanges,
  isSameWrittenPlaylist,
  recordPlaylistTrackChanges,
  playlistTrackKey,
  type PlaylistTrackChanges,
} from '@/core/playlistTrackChanges'
import { isOwnFavoriteList } from '@/core/platformPlaylists'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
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
  onDetailLoaded?: (detail: DetailInfo) => void
  isDetailVisible: () => boolean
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
  onRemoveMusic?: OnlineListProps['onRemoveMusic']
}

export interface MusicListType {
  loadList: (
    source: LX.OnlineSource,
    listId: string,
    isRefresh?: boolean
  ) => Promise<DetailInfo | undefined>
  loadLocalList: (musics: LX.Music.MusicInfoOnline[]) => DetailInfo
  scrollToInfo: (info: LX.Music.MusicInfoOnline) => void
  scrollToTop: (animated?: boolean) => void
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
      onDetailLoaded,
      useLocalData,
      loader,
      isDetailVisible,
      playListContext = 'playlist',
      isOverlay,
      onChangePosition,
      onToggleSource,
      onRemoveMusic,
    },
    ref
  ) => {
    const listRef = useRef<OnlineListType>(null)
    const isUnmountedRef = useRef(false)
    const info = useListInfo()
    const infoRef = useRef(info)
    infoRef.current = info
    const clickPlaylistAdd = useSettingValue('list.isClickPlaylistAdd')
    const clickLeaderboardAdd = useSettingValue('list.isClickLeaderboardAdd')
    const playListOnPress =
      playListContext === 'leaderboard' ? clickLeaderboardAdd : clickPlaylistAdd
    const fetchPage = useCallback(
      (page: number, isRefresh = false) =>
        loader
          ? loader.getPage(page, isRefresh)
          : getListDetail(info.id, info.source, page, isRefresh),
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
      info.source === 'wy'
        ? 'common.wy_cookie'
        : info.source === 'kg'
          ? 'common.kg_cookie'
          : 'common.tx_cookie'
    )
    const heartSource =
      info.source === 'wy' || info.source === 'tx' || info.source === 'kg' ? info.source : null
    const favoriteRowsSource =
      !useLocalData &&
      heartSource &&
      isOwnFavoriteList(
        capturePlaylistAccount(heartSource),
        `${heartSource}__${info.id.replace(/^[a-z]+__/, '')}`
      )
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

    const detailAccountVersion =
      !useLocalData && heartSource ? capturePlaylistAccount(heartSource).version : -1
    const previousAccount = useRef({
      source: info.source,
      id: info.id,
      useLocalData,
      version: detailAccountVersion,
    })
    const fuzzySearchRef = useRef(isFuzzySearch)
    fuzzySearchRef.current = isFuzzySearch
    const readGeneration = useRef(0)
    const refreshingGeneration = useRef<number>()
    const initialReadPending = useRef(false)
    const displayedGeneration = useRef<object | undefined>(undefined)
    const displayedPage = useRef(0)
    const scheduledRefresh = useRef<ReturnType<typeof setTimeout>>()
    const canUseRead = useCallback(
      (generation: number) => {
        const current = songlistState.listDetailInfo
        return (
          !isUnmountedRef.current &&
          generation === readGeneration.current &&
          current.source === info.source &&
          current.id === info.id
        )
      },
      [info.source, info.id]
    )

    const isFullLoaded = useCallback(() => {
      if (useLocalData || fullLoadedRef.current) return true
      const total = songlistState.listDetailInfo.total
      return total > 0 && fullListRef.current.length >= total
    }, [useLocalData])

    const ensureFullList = useCallback(() => {
      if (isFullLoaded()) return Promise.resolve(fullListRef.current)
      if (fullLoadRef.current) return fullLoadRef.current
      const generation = readGeneration.current
      const request = fetchAll()
      const fetchedGeneration = getPlaylistDetailGeneration(info.source, info.id)
      const task = request
        .then((fetched) => {
          if (!canUseRead(generation)) return fullListRef.current
          displayedGeneration.current = fetchedGeneration
          const list = fetched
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
            requestAnimationFrame(() => {
              if (canUseRead(generation) && !searchTextRef.current.trim())
                listRef.current?.setList(list)
            })
          }
          return list
        })
        .finally(() => {
          if (fullLoadRef.current === task) fullLoadRef.current = null
        })
      fullLoadRef.current = task
      return task
    }, [isFullLoaded, fetchAll, info.source, info.id, canUseRead])

    useEffect(() => {
      if (!fullListRef.current.length) return
      const text = searchText.trim()
      if (!text) {
        listRef.current?.setList(fullListRef.current)
        listRef.current?.setStatus(isFullLoaded() ? 'end' : 'idle')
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
        const generation = readGeneration.current
        const currentList = songlistState.listDetailInfo.list
        void getListMusics(LIST_IDS.TEMP).then((fullList) => {
          if (!canUseRead(generation) || fullList.length <= currentList.length) return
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
    }, [locateKey, isOverlay, canUseRead])

    const createDetailInfo = useCallback(
      (detail?: typeof songlistState.listDetailInfo.info, total?: number) =>
        projectPlaylistDetail(infoRef.current, detail, total),
      []
    )

    const refreshDetail = useCallback(
      async (mode: 'initial' | 'background' | 'manual', throughPage?: number) => {
        if (mode === 'background' && !isDetailVisible()) return
        clearTimeout(scheduledRefresh.current)
        scheduledRefresh.current = undefined
        const generation = ++readGeneration.current
        refreshingGeneration.current = generation
        fullLoadRef.current = null
        initialReadPending.current = mode === 'initial'
        const { id, source } = info
        const before = songlistState.listDetailInfo
        const sameList = before.source === source && before.id === id
        let lastPage = throughPage ?? 1
        if (!loader && mode !== 'initial' && searchTextRef.current.trim()) lastPage = Infinity
        else if (mode === 'background' && !loader && throughPage == null)
          lastPage = fullLoadedRef.current ? Infinity : Math.max(1, displayedPage.current)

        if (!sameList) {
          clearListDetail()
          setListDetailInfo(source, id)
          const current = songlistState.listDetailInfo
          current.list = fullListRef.current
          current.page = displayedPage.current || 1
          current.total = current.list.length
        }
        if (mode === 'initial') listRef.current?.setStatus('loading')
        else if (mode === 'manual') listRef.current?.setStatus('refreshing')

        try {
          const request = loader
            ? fetchPage(1, mode !== 'initial')
            : getFreshPlaylistPrefix(source, id, lastPage, mode !== 'initial' || !!heartSource)
          const fetchedGeneration = getPlaylistDetailGeneration(source, id)
          const result = await request
          if (!canUseRead(generation) || (mode === 'background' && !isDetailVisible())) return
          if (!result.list.length && result.total !== 0) throw new Error('歌单详情数据不完整')
          const detail = setListDetail(result, id, 1)
          detail.page = result.page
          displayedGeneration.current = fetchedGeneration
          displayedPage.current = detail.page
          fullListRef.current = detail.list
          fullLoadedRef.current = detail.page >= detail.maxPage
          listRef.current?.deferAutoLoadMore()
          listRef.current?.setList(
            filterList(detail.list, searchTextRef.current.trim(), fuzzySearchRef.current)
          )
          listRef.current?.setStatus(fullLoadedRef.current ? 'end' : 'idle')
          const projected = createDetailInfo(detail.info, detail.total)
          onDetailLoaded?.(projected)
        } catch (error) {
          if (!canUseRead(generation) || (mode === 'background' && !isDetailVisible())) return
          if (mode === 'initial') {
            listRef.current?.setStatus('error')
            throw error
          }
          listRef.current?.setStatus(fullLoadedRef.current ? 'end' : 'idle')
          if (mode === 'manual') toast('歌单更新失败')
        } finally {
          if (refreshingGeneration.current === generation) {
            refreshingGeneration.current = undefined
            initialReadPending.current = false
          }
        }
      },
      [
        info.id,
        info.source,
        loader,
        heartSource,
        fetchPage,
        createDetailInfo,
        onDetailLoaded,
        canUseRead,
        isDetailVisible,
      ]
    )

    useLayoutEffect(() => {
      ++readGeneration.current
      refreshingGeneration.current = undefined
      initialReadPending.current = false
      displayedGeneration.current = undefined
      displayedPage.current = 0
      if (fullListRef.current.length) listRef.current?.setList([])
      fullListRef.current = []
      fullLoadRef.current = null
      fullLoadedRef.current = false
      return () => {
        clearTimeout(scheduledRefresh.current)
        scheduledRefresh.current = undefined
      }
    }, [info.id, info.source, useLocalData, detailAccountVersion])

    useLayoutEffect(() => {
      const previous = previousAccount.current
      const accountChanged =
        previous.source === info.source &&
        previous.id === info.id &&
        previous.useLocalData === useLocalData &&
        previous.version !== detailAccountVersion
      previousAccount.current = {
        source: info.source,
        id: info.id,
        useLocalData,
        version: detailAccountVersion,
      }
      if (!heartSource || useLocalData) return
      if (accountChanged && isDetailVisible()) {
        const detail = songlistState.listDetailInfo
        if (detail.source === info.source && detail.id === info.id) clearListDetail()
        void refreshDetail('initial').catch(() => {})
      }
      if (loader) return
      const account = capturePlaylistAccount(heartSource)
      const onWrite = (change: PlaylistTrackChanges) => {
        if (
          change.source !== heartSource ||
          !isCurrentPlaylistAccount(account) ||
          !isSameWrittenPlaylist(heartSource, info.id, change.listId)
        )
          return

        ++readGeneration.current
        refreshingGeneration.current = undefined
        fullLoadRef.current = null
        clearTimeout(scheduledRefresh.current)
        scheduledRefresh.current = undefined
        if (!isDetailVisible()) return
        const detail = songlistState.listDetailInfo
        const sameList = detail.source === info.source && detail.id === info.id
        const previous = fullListRef.current
        const delta = recordPlaylistTrackChanges(change)
        const next = delta.size ? applyPlaylistTrackChanges(previous, heartSource, delta) : previous
        if (sameList) {
          detail.list = next
          const removed = [...delta.values()].filter((song) => song === null).length
          const removedLoaded = previous.filter(
            (song) => delta.get(playlistTrackKey(heartSource, song)) === null
          ).length
          const added = change.addedCount ?? next.length - (previous.length - removedLoaded)
          detail.total = Math.max(next.length, detail.total + added - removed)
          detail.maxPage = Math.ceil(detail.total / detail.limit)
          onDetailLoaded?.(createDetailInfo(detail.info, detail.total))
        }
        if (next !== previous) {
          fullListRef.current = next
          listRef.current?.setList(
            filterList(next, searchTextRef.current.trim(), fuzzySearchRef.current)
          )
        }
        listRef.current?.deferAutoLoadMore()
        listRef.current?.setStatus(sameList && next.length >= detail.total ? 'end' : 'idle')

        const ownFavorites =
          change.likes ||
          isOwnFavoriteList(account, `${heartSource}__${info.id.replace(/^[a-z]+__/, '')}`)
        // A write must not strand a page whose first read was invalidated before it had any snapshot.
        if (ownFavorites && !initialReadPending.current) return
        scheduledRefresh.current = setTimeout(() => {
          scheduledRefresh.current = undefined
          if (!isUnmountedRef.current && isCurrentPlaylistAccount(account) && isDetailVisible()) {
            const mode = initialReadPending.current ? 'initial' : 'background'
            void refreshDetail(mode).catch(() => {})
          }
        }, 100)
      }
      global.app_event.on('playlist_updated', onWrite)
      return () => global.app_event.off('playlist_updated', onWrite)
    }, [
      heartSource,
      info.id,
      info.source,
      useLocalData,
      loader,
      detailAccountVersion,
      onDetailLoaded,
      createDetailInfo,
      isDetailVisible,
      refreshDetail,
    ])

    useImperativeHandle(
      ref,
      () => ({
        async loadList(source, id, isRefresh = false) {
          const store = songlistState.listDetailInfo
          const hasCurrent = store.id === id && store.source === source
          if (!loader && hasCurrent && (isRefresh || store.list.length || store.info.img)) {
            if (!isRefresh) {
              fullListRef.current = store.list
              displayedPage.current = store.page
              fullLoadedRef.current = store.page >= store.maxPage
              listRef.current?.setList(
                filterList(store.list, searchTextRef.current.trim(), fuzzySearchRef.current)
              )
            }
            const cachedDetail = createDetailInfo(store.info, store.total)
            void refreshDetail('background')
            return isRefresh ? undefined : cachedDetail
          }
          await refreshDetail(isRefresh && displayedPage.current ? 'background' : 'initial')
          return undefined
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
          return createDetailInfo(undefined, musics.length)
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
                const filtered = filterList(
                  castedList,
                  searchTextRef.current.trim(),
                  fuzzySearchRef.current
                )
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
      [
        info.source,
        info.id,
        searchText,
        isFuzzySearch,
        useLocalData,
        loader,
        detailAccountVersion,
        onDetailLoaded,
        createDetailInfo,
        refreshDetail,
      ]
    )

    useEffect(() => {
      isUnmountedRef.current = false
      return () => {
        isUnmountedRef.current = true
      }
    }, [])

    const handlePlayList: OnlineListProps['onPlayList'] = (index) => {
      const listDetailInfo = songlistState.listDetailInfo
      const displayedList = listRef.current?.getList() ?? []
      const keyword = searchTextRef.current.trim()
      const fuzzy = fuzzySearchRef.current
      const clicked = displayedList[index] ?? listDetailInfo.list[index]
      const storeAtIndex = listDetailInfo.list[index]
      const fullList = fullListRef.current
      const targetList = fullList.length ? fullList : listDetailInfo.list
      const fullIndex = clicked ? targetList.findIndex((m) => m.id === clicked.id) : -1
      const playIndex = fullIndex > -1 ? fullIndex : index
      const targetSong = targetList[playIndex]
      console.log(
        `[LIST][detail][play_index_map] mode=${useLocalData ? 'local' : 'online'} listId=${listDetailInfo.id} search=${keyword ? 'Y' : 'N'} keyword="${keyword}" fuzzy=${fuzzy} displayed_len=${displayedList.length} full_len=${fullList.length} clicked_index=${index} clicked_id=${clicked?.id ?? 'none'} clicked="${clicked?.name ?? ''}" clicked_source=${clicked?.source ?? 'none'} clicked_pic=${clicked?.meta?.picUrl ?? ''} store_at_index_id=${storeAtIndex?.id ?? 'none'} store_at_index="${storeAtIndex?.name ?? ''}" full_index=${fullIndex} play_index=${playIndex} target_id=${targetSong?.id ?? 'none'} target="${targetSong?.name ?? ''}"`
      )

      if (useLocalData) {
        void playLocalList(listDetailInfo.id, targetList, playIndex)
        return
      }
      void handlePlay(listDetailInfo.id, listDetailInfo.source, targetList, playIndex)
    }

    const handleRefresh: OnlineListProps['onRefresh'] = () => {
      if (!useLocalData) void refreshDetail('manual')
    }

    const handleLoadMore: OnlineListProps['onLoadMore'] = () => {
      if (
        useLocalData ||
        scheduledRefresh.current ||
        refreshingGeneration.current === readGeneration.current
      )
        return
      const source = info.source
      const id = info.id
      const storeIsThisList =
        songlistState.listDetailInfo.source === source && songlistState.listDetailInfo.id === id
      if (!storeIsThisList) {
        if (isDetailVisible()) void refreshDetail('background', displayedPage.current + 1)
        return
      }
      listRef.current?.setStatus('loading')
      const loadedCount = songlistState.listDetailInfo.list.length
      const page = loadedCount ? songlistState.listDetailInfo.page + 1 : 1
      console.log(
        `[LIST][detail] load_more_or_retry source=${source} id=${id} page=${page} loaded=${loadedCount} store_is_this_list=${storeIsThisList}`
      )
      const rebuild =
        !loader && needsPlaylistPageRebuild(source, id, page, displayedGeneration.current)
      const generation = rebuild ? ++readGeneration.current : readGeneration.current
      const request = rebuild ? getFreshPlaylistPrefix(source, id, page) : fetchPage(page)
      const fetchedGeneration = getPlaylistDetailGeneration(source, id)
      request
        .then((listDetail) => {
          if (!canUseRead(generation)) return
          displayedGeneration.current = fetchedGeneration
          const result = setListDetail(listDetail, id, rebuild ? 1 : page)
          if (rebuild) {
            result.page = listDetail.page
            onDetailLoaded?.(createDetailInfo(result.info, result.total))
          }
          if (page === 1 || rebuild) {
            fullListRef.current = [...result.list]
          } else {
            const existingIds = new Set(fullListRef.current.map((m) => m.id))
            const newSongs = result.list.filter((m) => !existingIds.has(m.id))
            fullListRef.current = [...fullListRef.current, ...newSongs]
          }
          const currentKeyword = searchTextRef.current.trim()
          const filtered = currentKeyword
            ? filterList(fullListRef.current, currentKeyword, fuzzySearchRef.current)
            : fullListRef.current
          logListHead(
            'load_more_done (display_order)',
            fullListRef.current,
            `source=${source} id=${id} page=${page} maxPage=${result.maxPage}`
          )
          listRef.current?.setList(filtered)
          displayedPage.current = result.page
          fullLoadedRef.current = result.maxPage <= result.page
          listRef.current?.setStatus(fullLoadedRef.current ? 'end' : 'idle')
        })
        .catch((err) => {
          if (!canUseRead(generation)) return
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

    const handleListUpdate = useCallback(
      (newList: LX.Music.MusicInfoOnline[]) => {
        const detail = songlistState.listDetailInfo
        if (
          isUnmountedRef.current ||
          searchTextRef.current.trim() ||
          detail.source !== info.source ||
          detail.id !== info.id
        )
          return
        detail.list = newList
      },
      [info.source, info.id]
    )

    return (
      <OnlineList
        componentId={componentId}
        ref={listRef}
        onPlayList={handlePlayList}
        onRefresh={handleRefresh}
        onLoadMore={handleLoadMore}
        onListUpdate={handleListUpdate}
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
        onRemoveMusic={onRemoveMusic}
        variant="card"
        showIndex
      />
    )
  }
)
