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
    // 补页循环的令牌：任何一次新的搜索 / 新的点击播放都会 +1，作废上一次的补页循环。
    // ⚠️ 补页循环与搜索请求共用 searchMusicState.listInfos[源].key 作在途令牌，
    //    两者并发时会把对方的 key 冲掉（对方拿到 []，界面表现为「搜索没结果」）。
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

    // 长按播放器定位：当前歌曲来自搜索结果时，等结果列表里出现这首歌再滚过去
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

      // 点搜索歌曲：把这一首加入「试听列表」(DEFAULT) 留存，但不切换过去播放——
      // 临时列表(TEMP)负责把整张搜索结果当临时歌单给用户连听，两者互不干扰。
      // 刻意不调用 playList(DEFAULT)，否则会把当前播放切到试听列表、耽误临时列表的整列连听。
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
          // ⚠️ 列表已卸载（用户清空关键词 / 换词 → 本组件被卸载）时必须停止补页。
          //    否则在途请求会继续改写 searchMusicState.listInfos[源].key，
          //    把用户新一次搜索写入的 key 冲掉 → 新搜索被判过期 → 返回 []（第二次搜索没结果）。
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
          // ⚠️ 绝不能把空列表写进 TEMP：临时列表被写空后 watchList 会判定
          //    「当前播放的歌已不在列表里」→ playNext → 列表为空 → handleToggleStop()
          //    → setPlayMusicInfo(null, null) + setProgress(0,0)，播放器与进度被一起清掉。
          //    返回空数组只有两种可能：查询已被新搜索改写（上面已拦），或确无更多数据。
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
        // 双 Dock 折叠（2026-10-30）：`OnlineList` 已透传 onScroll（index.tsx:55/97/411），这里只转一手
        onScroll={onScroll}
        forcePlayList
        checkHomePagerIdle
      />
    )
  }
)
