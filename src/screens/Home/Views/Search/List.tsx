import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { InitState as SearchState } from '@/store/search/state'
import type { Source as MusicSource } from '@/store/search/music/state'
import type { Source as SongListSource } from '@/store/search/songlist/state'
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'
import MusicList, { type MusicListType } from './MusicList'
import BlankView, { type BlankViewType } from './BlankView'
import SonglistList from './SonglistList'
import SearchResultList from '@/screens/Home/Views/Search/SearchResultList.tsx'

interface ListProps {
  onSearch: (keyword: string) => void
  onOpenDetail: (item: any) => void
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void
}
export interface ListType {
  loadList: (
    text: string,
    source: MusicSource | SongListSource,
    type: SearchState['searchType']
  ) => void
}

export default forwardRef<ListType, ListProps>(({ onSearch, onOpenDetail, onScroll }, ref) => {
  const handleScroll = onScroll
  const [listType, setListType] = useState<SearchState['searchType']>('music')
  const [showBlankView, setShowListView] = useState(true)
  const [currentSource, setCurrentSource] = useState<MusicSource | SongListSource>('wy')
  const [listKey, setListKey] = useState('')
  const listRef = useRef<MusicListType>(null)
  const blankViewRef = useRef<BlankViewType>(null)

  //
  //
  const requestSeqRef = useRef(0)
  const pendingRef = useRef<{
    seq: number
    text: string
    source: MusicSource | SongListSource
  } | null>(null)
  const [dispatchSeq, setDispatchSeq] = useState(0)

  useImperativeHandle(
    ref,
    () => ({
      loadList(text, source, type) {
        const seq = ++requestSeqRef.current
        setCurrentSource(source)
        if (text) {
          setShowListView(false)
          setListType(type)
          setListKey(`${type}:${source}:${text}`)
        } else {
          setShowListView(true)
        }
        pendingRef.current = { seq, text, source }
        setDispatchSeq(seq)
      },
    }),
    []
  )

  useEffect(() => {
    const pending = pendingRef.current
    if (!pending || pending.seq !== requestSeqRef.current) return
    pendingRef.current = null
    if (pending.text) {
      listRef.current?.loadList(pending.text, pending.source)
    } else {
      blankViewRef.current?.show(pending.source)
    }
  }, [dispatchSeq])

  const renderList = () => {
    switch (listType) {
      case 'songlist':
        return (
          <SonglistList
            key={listKey}
            ref={listRef}
            onOpenDetail={onOpenDetail}
            onScroll={handleScroll}
          />
        )
      case 'singer':
        return (
          <SearchResultList
            key={listKey}
            ref={listRef}
            searchType="singer"
            source={currentSource}
            onScroll={handleScroll}
          />
        )
      case 'album':
        return (
          <SearchResultList
            key={listKey}
            ref={listRef}
            searchType="album"
            source={currentSource}
            onScroll={handleScroll}
          />
        )
      case 'mv':
        return (
          <SearchResultList
            key={listKey}
            ref={listRef}
            searchType="mv"
            source={currentSource}
            onScroll={handleScroll}
          />
        )
      case 'music':
      default:
        return (
          <MusicList
            key={listKey}
            ref={listRef}
            onOpenDetail={onOpenDetail}
            onScroll={handleScroll}
          />
        )
    }
  }

  return showBlankView ? <BlankView ref={blankViewRef} onSearch={onSearch} /> : renderList()
})
