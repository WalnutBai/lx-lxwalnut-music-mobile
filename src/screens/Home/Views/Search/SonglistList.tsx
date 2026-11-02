import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

import { search } from '@/core/search/songlist'
import Songlist, {
  type SonglistProps,
  type SonglistType,
} from '@/screens/Home/Views/SongList/components/Songlist'
import searchSonglistState, {ListInfoItem, type Source} from '@/store/search/songlist/state'
import { SEARCH_SONGLIST_SCROLL_POSITION_KEY } from '@/config/constant'
import { saveListPosition } from '@/utils/data'

// export type MusicListProps = Pick<OnlineListProps,
// 'onLoadMore'
// | 'onPlayList'
// | 'onRefresh'
// >

export interface MusicListType {
  loadList: (text: string, source: Source) => void
}
interface SonglistListProps {
  onOpenDetail: (item: ListInfoItem, index: number) => void
  onScroll?: SonglistProps['onScroll']
}
export default forwardRef<MusicListType, SonglistListProps>(({ onOpenDetail, onScroll }, ref) => {
  const listRef = useRef<SonglistType>(null)
  const searchInfoRef = useRef<{ text: string; source: Source }>({ text: '', source: 'kw' })
  const isUnmountedRef = useRef(false)
  const requestIdRef = useRef(0)
  useImperativeHandle(
    ref,
    () => ({
      async loadList(text, source) {
        const requestId = ++requestIdRef.current
        // const listDetailInfo = searchSonglistState.listDetailInfo
        if (
          searchSonglistState.searchText == text &&
          searchSonglistState.source == source &&
          searchSonglistState.listInfos[searchSonglistState.source]!.list.length
        ) {
          requestAnimationFrame(() => {
            if (isUnmountedRef.current || requestId !== requestIdRef.current) return
            listRef.current?.setList(
              searchSonglistState.listInfos[searchSonglistState.source]!.list,
              source == 'all'
            )
          })
          return
        }
        listRef.current?.setList([], source == 'all')
        listRef.current?.setStatus('loading')
        void saveListPosition(SEARCH_SONGLIST_SCROLL_POSITION_KEY, 0)
        const page = 1
        searchInfoRef.current.text = text
        searchInfoRef.current.source = source
        return search(text, page, source)
          .then((list) => {
            // const result = setListInfo(listDetail, id, page)
            if (isUnmountedRef.current || requestId !== requestIdRef.current) return
            requestAnimationFrame(() => {
              if (isUnmountedRef.current || requestId !== requestIdRef.current) return
              listRef.current?.setList(list, source == 'all')
              listRef.current?.setStatus(
                searchSonglistState.maxPages[source] == page ? 'end' : 'idle'
              )
            })
          })
          .catch((err: any) => {
            if (isUnmountedRef.current || requestId !== requestIdRef.current) return
            console.error(
              `[搜索歌单 ✗] loadList 失败 源=${source} 关键词="${text}" page=${page}：name=${
                err?.name
              } message=${err?.message} stack=${err?.stack}`,
              err instanceof Error ? err.message : err
            )
            listRef.current?.setStatus('error')
          })
      },
    }),
    []
  )

  useEffect(() => {
    isUnmountedRef.current = false
    return () => {
      isUnmountedRef.current = true
    }
  }, [])

  const handleRefresh: SonglistProps['onRefresh'] = () => {
    const requestId = ++requestIdRef.current
    const page = 1
    listRef.current?.setStatus('refreshing')
    search(searchInfoRef.current.text, page, searchInfoRef.current.source)
      .then((list) => {
        // const result = setListInfo(listDetail, searchSonglistState.listDetailInfo.id, page)
        if (isUnmountedRef.current || requestId !== requestIdRef.current) return
        listRef.current?.setList(list, searchInfoRef.current.source == 'all')
        listRef.current?.setStatus(
          searchSonglistState.maxPages[searchInfoRef.current.source] == page ? 'end' : 'idle'
        )
      })
      .catch((err: any) => {
        if (isUnmountedRef.current || requestId !== requestIdRef.current) return
        console.error(
          `[搜索歌单 ✗] 请求失败 源=${searchInfoRef.current.source} 关键词="${
            searchInfoRef.current.text
          }" page=${page}：name=${err?.name} message=${err?.message} stack=${err?.stack}`,
          err instanceof Error ? err.message : err
        )
        listRef.current?.setStatus('error')
      })
  }
  const handleLoadMore: SonglistProps['onLoadMore'] = () => {
    const requestId = ++requestIdRef.current
    listRef.current?.setStatus('loading')
    const info = searchSonglistState.listInfos[searchInfoRef.current.source]!
    const page = info.list.length ? info.page + 1 : 1
    search(searchInfoRef.current.text, page, searchInfoRef.current.source)
      .then((list) => {
        // const result = setListInfo(listDetail, searchSonglistState.listDetailInfo.id, page)
        if (isUnmountedRef.current || requestId !== requestIdRef.current) return
        listRef.current?.setList(list, searchInfoRef.current.source == 'all')
        listRef.current?.setStatus(
          searchSonglistState.maxPages[searchInfoRef.current.source] == page ? 'end' : 'idle'
        )
      })
      .catch((err: any) => {
        if (isUnmountedRef.current || requestId !== requestIdRef.current) return
        console.error(
          `[搜索歌单 ✗] 请求失败 源=${searchInfoRef.current.source} 关键词="${
            searchInfoRef.current.text
          }" page=${page}：name=${err?.name} message=${err?.message} stack=${err?.stack}`,
          err instanceof Error ? err.message : err
        )
        listRef.current?.setStatus('error')
      })
  }

  return (
    <Songlist
      ref={listRef}
      onRefresh={handleRefresh}
      onLoadMore={handleLoadMore}
      onOpenDetail={onOpenDetail}
      onScroll={onScroll}
      scrollPositionKey={SEARCH_SONGLIST_SCROLL_POSITION_KEY}
    />
  )
})
