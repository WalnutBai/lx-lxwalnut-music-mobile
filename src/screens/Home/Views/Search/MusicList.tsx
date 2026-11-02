import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import OnlineList, { type OnlineListType, type OnlineListProps } from '@/components/OnlineList'
import { search } from '@/core/search/music'
import searchMusicState, { type Source } from '@/store/search/music/state'
import { playOnlineList, setTempList, addListMusics } from '@/core/list'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { LIST_IDS } from '@/config/constant'
import { getPlayingMusicInfo, scrollToPlayingWhenReady } from '@/core/jumpIntent'

export interface MusicListType {
  loadList: (text: string, source: Source) => void
}

export default forwardRef<MusicListType, { onOpenDetail: (item: any) => void; onScroll?: OnlineListProps['onScroll'] }>(
  ({ onOpenDetail, onScroll }, ref) => {
    const listRef = useRef<OnlineListType>(null)
    const searchInfoRef = useRef<{ text: string; source: Source }>({ text: '', source: 'kw' })
    const isUnmountedRef = useRef(false)
    const requestIdRef = useRef(0)
    const loadingQueryKeyRef = useRef<string | null>(null)
    const prefetchTokenRef = useRef(0)
    useImperativeHandle(
      ref,
      () => ({
        async loadList(text, source) {
          const queryKey = `${source}__${text}`
          if (loadingQueryKeyRef.current === queryKey) return
          loadingQueryKeyRef.current = queryKey
          const requestId = ++requestIdRef.current
          prefetchTokenRef.current++
          searchInfoRef.current = { text, source }
          listRef.current?.setList([], false, source == 'all')
          if (
            searchMusicState.searchText == text &&
            searchMusicState.source == source &&
            searchMusicState.listInfos[source]!.list.length
          ) {
            loadingQueryKeyRef.current = null
            requestAnimationFrame(() => {
              if (isUnmountedRef.current || requestId !== requestIdRef.current) return
              const info = searchMusicState.listInfos[source]!
              listRef.current?.setList(info.list, false, source == 'all')
              listRef.current?.setStatus(info.maxPage <= info.page ? 'end' : 'idle')
            })
            return
          }

          listRef.current?.setStatus('loading')
          const page = 1
          return search(text, page, source)
            .then((list) => {
              if (isUnmountedRef.current || requestId !== requestIdRef.current) return
              listRef.current?.setList(list, false, source == 'all')
              listRef.current?.setStatus(
                searchMusicState.listInfos[source]!.maxPage <= page ? 'end' : 'idle'
              )
            })
            .catch((err: any) => {
              if (isUnmountedRef.current || requestId !== requestIdRef.current) return
              console.error(
                `[搜索歌曲 ✗] loadList 失败 源=${source} 关键词="${text}" page=${page}：name=${
                  err?.name
                } message=${err?.message} stack=${err?.stack}`,
                err instanceof Error ? err.message : err
              )
              listRef.current?.setStatus('error')
            })
            .finally(() => {
              if (loadingQueryKeyRef.current === queryKey) loadingQueryKeyRef.current = null
            })
        },
      }),
      []
    )

    useEffect(() => {
      isUnmountedRef.current = false
      return () => {
        isUnmountedRef.current = true
        requestIdRef.current++
        loadingQueryKeyRef.current = null
      }
    }, [])

    const jumpScrollCleanupRef = useRef<(() => void) | null>(null)
    useEffect(() => {
      const handleJumpPosition = () => {
        let listId = playerState.playMusicInfo.listId
        if (listId === LIST_IDS.TEMP) listId = listState.tempListMeta.id
        if (!listId || !listId.startsWith('search__')) return

        const info = getPlayingMusicInfo() as LX.Music.MusicInfoOnline | null
        if (!info) return

        jumpScrollCleanupRef.current?.()
        jumpScrollCleanupRef.current = scrollToPlayingWhenReady(
          () => listRef.current?.getList(),
          (target) => listRef.current?.scrollToInfo(target),
          info,
          { maxTries: 5, interval: 300 }
        )
      }
      global.app_event.on('jumpListPosition', handleJumpPosition)
      return () => {
        global.app_event.off('jumpListPosition', handleJumpPosition)
        jumpScrollCleanupRef.current?.()
        jumpScrollCleanupRef.current = null
      }
    }, [])

    const handleRefresh: OnlineListProps['onRefresh'] = () => {
      const requestId = ++requestIdRef.current
      const page = 1
      const { text, source } = searchInfoRef.current
      const queryKey = `${source}__${text}`
      loadingQueryKeyRef.current = queryKey
      listRef.current?.setStatus('refreshing')
      search(text, page, source)
        .then((list) => {
          if (isUnmountedRef.current || requestId !== requestIdRef.current) return
          listRef.current?.setList(list, false, source == 'all')
          listRef.current?.setStatus(
            searchMusicState.listInfos[source]!.maxPage <= page ? 'end' : 'idle'
          )
        })
        .catch((err: any) => {
          if (isUnmountedRef.current || requestId !== requestIdRef.current) return
          console.error(
            `[搜索歌曲 ✗] 请求失败 源=${source} 关键词="${text}" page=${page}：name=${
              err?.name
            } message=${err?.message} stack=${err?.stack}`,
            err instanceof Error ? err.message : err
          )
          listRef.current?.setStatus('error')
        })
        .finally(() => {
          if (loadingQueryKeyRef.current === queryKey) loadingQueryKeyRef.current = null
        })
    }
    const handleLoadMore: OnlineListProps['onLoadMore'] = () => {
      const requestId = ++requestIdRef.current
      const { text, source } = searchInfoRef.current
      listRef.current?.setStatus('loading')
      const info = searchMusicState.listInfos[source]!
      const page = info.list.length ? info.page + 1 : 1
      search(text, page, source)
        .then((list) => {
          if (isUnmountedRef.current || requestId !== requestIdRef.current) return
          listRef.current?.setList(list, true, source == 'all')
          listRef.current?.setStatus(info.maxPage <= page ? 'end' : 'idle')
        })
        .catch((err: any) => {
          if (isUnmountedRef.current || requestId !== requestIdRef.current) return
          console.error(
            `[搜索歌曲 ✗] 请求失败 源=${source} 关键词="${text}" page=${page}：name=${
              err?.name
            } message=${err?.message} stack=${err?.stack}`,
            err instanceof Error ? err.message : err
          )
          listRef.current?.setStatus('error')
        })
    }
    const handlePlayList: OnlineListProps['onPlayList'] = (index) => {
      const list = listRef.current?.getList() ?? []
      const musicInfo = list[index]
      const bilibiliData = (musicInfo?.meta as Record<string, any> | undefined)?._bilibiliData
      if (musicInfo?.source === 'bilibili' && bilibiliData?.pageCount > 1) {
        onOpenDetail({
          id: bilibiliData.bvid || String(bilibiliData.aid),
          author: musicInfo.singer,
          name: musicInfo.name,
          source: 'bilibili',
          img: (musicInfo.meta as any)?.picUrl,
          desc: `${bilibiliData.pageCount} 个分P`,
          total: bilibiliData.pageCount,
        })
        return
      }
      if (!musicInfo) return

      void addListMusics(
        LIST_IDS.DEFAULT,
        [musicInfo],
        settingState.setting['list.addMusicLocationType']
      )

      const { text, source } = searchInfoRef.current
      const listId = `search__${source}__${text}`
      const prefetchToken = ++prefetchTokenRef.current
      void playOnlineList(listId, list, index).then(async () => {
        const listInfo = searchMusicState.listInfos[source]!
        const maxPrefetchPages = 50
        const prefetchEnd = Math.min(listInfo.maxPage, listInfo.page + maxPrefetchPages)
        for (let page = listInfo.page + 1; page <= prefetchEnd; page++) {
          if (
            isUnmountedRef.current ||
            prefetchTokenRef.current !== prefetchToken ||
            searchInfoRef.current.text !== text ||
            searchInfoRef.current.source !== source ||
            listState.tempListMeta.id !== listId
          ) {
            return
          }
          const fullList = await search(text, page, source)
          if (
            isUnmountedRef.current ||
            prefetchTokenRef.current !== prefetchToken ||
            listState.tempListMeta.id !== listId ||
            !fullList.length
          ) {
            return
          }
          await setTempList(listId, [...fullList])
          listRef.current?.setList(fullList, false, source == 'all')
        }
        listRef.current?.setStatus('end')
      })
    }

    return (
      <OnlineList
        ref={listRef}
        listId="search"
        onRefresh={handleRefresh}
        onLoadMore={handleLoadMore}
        onPlayList={handlePlayList}
        onScroll={onScroll}
        forcePlayList
        checkHomePagerIdle
      />
    )
  }
)
