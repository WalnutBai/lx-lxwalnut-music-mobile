import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import type { InitState as SearchState } from '@/store/search/state'
import type { Source as MusicSource } from '@/store/search/music/state'
import type { Source as SongListSource } from '@/store/search/songlist/state'
import MusicList, { type MusicListType } from './MusicList'
import BlankView, { type BlankViewType } from './BlankView'
import SonglistList from './SonglistList'
import SearchResultList from '@/screens/Home/Views/Search/SearchResultList.tsx'

interface ListProps {
  onSearch: (keyword: string) => void
  onOpenDetail: (item: any) => void
}
export interface ListType {
  loadList: (
    text: string,
    source: MusicSource | SongListSource,
    type: SearchState['searchType']
  ) => void
}

export default forwardRef<ListType, ListProps>(({ onSearch, onOpenDetail }, ref) => {
  const [listType, setListType] = useState<SearchState['searchType']>('music')
  const [showBlankView, setShowListView] = useState(true)
  const [currentSource, setCurrentSource] = useState<MusicSource | SongListSource>('wy')
  const [listKey, setListKey] = useState('')
  const listRef = useRef<MusicListType>(null)
  const blankViewRef = useRef<BlankViewType>(null)

  useImperativeHandle(
    ref,
    () => ({
      loadList(text, source, type) {
        setCurrentSource(source)
        if (text) {
          setShowListView(false)
          setListType(type)
          setListKey(`${type}:${source}:${text}`)
          requestAnimationFrame(() => {
            listRef.current?.loadList(text, source)
          })
        } else {
          setShowListView(true)
          requestAnimationFrame(() => {
            blankViewRef.current?.show(source)
          })
        }
      },
    }),
    []
  )

  const renderList = () => {
    switch (listType) {
      case 'songlist':
        return <SonglistList key={listKey} ref={listRef} onOpenDetail={onOpenDetail} />
      case 'singer':
        return <SearchResultList key={listKey} ref={listRef} searchType="singer" source={currentSource} />
      case 'album':
        return <SearchResultList key={listKey} ref={listRef} searchType="album" source={currentSource} />
      case 'mv':
        return <SearchResultList key={listKey} ref={listRef} searchType="mv" source={currentSource} />
      case 'music':
      default:
        return <MusicList key={listKey} ref={listRef} onOpenDetail={onOpenDetail} />
    }
  }

  return showBlankView ? <BlankView ref={blankViewRef} onSearch={onSearch} /> : renderList()
})
