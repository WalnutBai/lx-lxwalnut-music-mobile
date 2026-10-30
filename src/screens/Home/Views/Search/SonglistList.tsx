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
  /** 双 Dock 折叠用（2026-10-30）：透传给歌单列表，由它在自己的 onScroll 里**组合**，不替换 */
  onScroll?: SonglistProps['onScroll']
}
export default forwardRef<MusicListType, SonglistListProps>(({ onOpenDetail, onScroll }, ref) => {
  const listRef = useRef<SonglistType>(null)
  const searchInfoRef = useRef<{ text: string; source: Source }>({ text: '', source: 'kw' })
  const isUnmountedRef = useRef(false)
  // 取数令牌（2026-10-30，与 MusicList.tsx:21-22 同一套）：本文件此前只有卸载守卫，缺代次判定 —
  // refresh 与 loadMore 并发时，慢的那条回来仍会 setList，把已换掉的那一页重新追加/覆盖上去
  //（表现为「刷新后列表长度翻倍」或「旧页盖新页」）。任何一次新请求（含换词换源）都 +1，
  // 作废所有在途请求的写回。
  const requestIdRef = useRef(0)
  useImperativeHandle(
    ref,
    () => ({
      async loadList(text, source) {
        const requestId = ++requestIdRef.current
        // const listDetailInfo = searchSonglistState.listDetailInfo
        // ⚠️ 缓存命中时不能先清空再回填：那会把保持挂载的列表内容瞬间清掉，
        // 滚动位置随之归零（返回详情后位置丢失的元凶之一）。只在需要重新请求时才清空。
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
        // ⚠️ 新搜索（新关键词/新音源）= 新结果：立即作废上一次的滚动位置记忆。
        // 否则列表组件一旦重建，会把旧搜索保存的偏移「恢复」到新结果上——
        // 表现为新歌单出现在上一次的滚动位置、且迭代恢复反复抽搐。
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
