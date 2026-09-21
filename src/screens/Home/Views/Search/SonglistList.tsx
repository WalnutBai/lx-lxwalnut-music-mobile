import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { log } from '@/utils/log'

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
}
export default forwardRef<MusicListType, SonglistListProps>(({ onOpenDetail }, ref) => {
  const listRef = useRef<SonglistType>(null)
  const searchInfoRef = useRef<{ text: string; source: Source }>({ text: '', source: 'kw' })
  const isUnmountedRef = useRef(false)
  useImperativeHandle(
    ref,
    () => ({
      async loadList(text, source) {
        // const listDetailInfo = searchSonglistState.listDetailInfo
        // ⚠️ 缓存命中时不能先清空再回填：那会把保持挂载的列表内容瞬间清掉，
        // 滚动位置随之归零（返回详情后位置丢失的元凶之一）。只在需要重新请求时才清空。
        if (
          searchSonglistState.searchText == text &&
          searchSonglistState.source == source &&
          searchSonglistState.listInfos[searchSonglistState.source]!.list.length
        ) {
          log.info('[搜索][歌单]loadList 命中缓存', {
            text,
            source,
            listLength: searchSonglistState.listInfos[source]!.list.length,
          })
          requestAnimationFrame(() => {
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
            if (isUnmountedRef.current) return
            requestAnimationFrame(() => {
              listRef.current?.setList(list, source == 'all')
              listRef.current?.setStatus(
                searchSonglistState.maxPages[searchSonglistState.source] == page ? 'end' : 'idle'
              )
            })
          })
          .catch((err: any) => {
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
    const page = 1
    listRef.current?.setStatus('refreshing')
    search(searchInfoRef.current.text, page, searchInfoRef.current.source)
      .then((list) => {
        // const result = setListInfo(listDetail, searchSonglistState.listDetailInfo.id, page)
        if (isUnmountedRef.current) return
        listRef.current?.setList(list, searchInfoRef.current.source == 'all')
        listRef.current?.setStatus(
          searchSonglistState.maxPages[searchSonglistState.source] == page ? 'end' : 'idle'
        )
      })
      .catch((err: any) => {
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
    listRef.current?.setStatus('loading')
    const info = searchSonglistState.listInfos[searchInfoRef.current.source]!
    const page = info.list.length ? info.page + 1 : 1
    search(searchInfoRef.current.text, page, searchInfoRef.current.source)
      .then((list) => {
        // const result = setListInfo(listDetail, searchSonglistState.listDetailInfo.id, page)
        if (isUnmountedRef.current) return
        listRef.current?.setList(list, searchInfoRef.current.source == 'all')
        listRef.current?.setStatus(
          searchSonglistState.maxPages[searchSonglistState.source] == page ? 'end' : 'idle'
        )
      })
      .catch((err: any) => {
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
      scrollPositionKey={SEARCH_SONGLIST_SCROLL_POSITION_KEY}
    />
  )
})
