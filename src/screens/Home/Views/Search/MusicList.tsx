import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import OnlineList, { type OnlineListType, type OnlineListProps } from '@/components/OnlineList'
import { search } from '@/core/search/music'
import searchMusicState, { type Source } from '@/store/search/music/state'

// export type MusicListProps = Pick<OnlineListProps,
// 'onLoadMore'
// | 'onPlayList'
// | 'onRefresh'
// >

export interface MusicListType {
  loadList: (text: string, source: Source) => void
}

export default forwardRef<MusicListType, {}>((props, ref) => {
  const listRef = useRef<OnlineListType>(null)
  const searchInfoRef = useRef<{ text: string; source: Source }>({ text: '', source: 'kw' })
  const isUnmountedRef = useRef(false)
  const requestIdRef = useRef(0)
  const loadingQueryKeyRef = useRef<string | null>(null)
  useImperativeHandle(
    ref,
    () => ({
      async loadList(text, source) {
        const queryKey = `${source}__${text}`
        if (loadingQueryKeyRef.current === queryKey) return
        loadingQueryKeyRef.current = queryKey
        const requestId = ++requestIdRef.current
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
          .catch(() => {
            if (isUnmountedRef.current || requestId !== requestIdRef.current) return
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
      .catch(() => {
        if (isUnmountedRef.current || requestId !== requestIdRef.current) return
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
      .catch(() => {
        if (isUnmountedRef.current || requestId !== requestIdRef.current) return
        listRef.current?.setStatus('error')
      })
  }

  return (
    <OnlineList
      ref={listRef}
      listId="search"
      onRefresh={handleRefresh}
      onLoadMore={handleLoadMore}
      checkHomePagerIdle
    />
  )
})
