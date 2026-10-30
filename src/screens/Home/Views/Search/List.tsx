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
  /**
   * 结果区的滚动回调（用于双 Dock 折叠，2026-10-30）。
   * 由 `SearchPage` 传下来、再原样透传给四个子列表各自的 `FlatList` —— 结果区是子组件，
   * 页面级拿不到它的滚动事件。四个分支里：
   * - 歌曲走 `OnlineList`（已经透传 `onScroll`，`components/OnlineList/index.tsx:55/97/411`）
   * - 歌手/专辑/MV、歌单需要本文件这次新加的可选 prop
   * ⚠️ 歌单分支的内部 `onScroll` 自带触底几何判据，那边用**组合**而不是替换（见 `Songlist/List.tsx`）。
   */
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
  // 结果区的 Dock 折叠接线（2026-10-30）：页面级拿不到子列表的滚动事件，所以在这里取一次、
  // 再透传给四个分支。没有 `DockCompactProvider`（旧导航 / push 屏）时该 hook 原样返回、零开销。
  // Dock 折叠已删除（2026-10-30）：原先这里再取一次 `useDockScrollHandler()` 转发给四个分支，
  // 现在没有消费者，直接只用调用方传进来的 `onScroll`（没有就是 undefined，与接折叠前一致）。
  const handleScroll = onScroll
  const [listType, setListType] = useState<SearchState['searchType']>('music')
  const [showBlankView, setShowListView] = useState(true)
  const [currentSource, setCurrentSource] = useState<MusicSource | SongListSource>('wy')
  const [listKey, setListKey] = useState('')
  const listRef = useRef<MusicListType>(null)
  const blankViewRef = useRef<BlankViewType>(null)

  // 取数令牌（2026-10-30）：每次 loadList 前进一代，只有**最新一代**允许下发到子列表。
  //
  // 原实现用 requestAnimationFrame 把「下发」推迟一帧，本质是赌「下一帧时带新 key 的子列表已经
  // 挂上了」。子在 commit 阶段换 key 重挂、ref 随之改指向，但 rAF 与 commit 的先后不是契约：
  // 同一帧内连发两次 loadList（换词 + 换平台/换类型），两次回调都不带代次，先到的那次会把旧
  // 关键词打到刚挂上的新实例上，再由子组件自己的 requestId 把**新**请求判成过期 → 列表停在空。
  // 改成「pending 载荷 + 提交后 effect 下发」，下发时机由 React 保证（ref 已在 commit 阶段挂好），
  // 且被更新的一代顶掉时直接丢弃，不再依赖帧时序。
  //
  // 注意：这是结构性加固，不是复现过故障后的修复 —— 本域没有真机/日志证据证明旧写法必然踩到，
  // 但它把「靠一帧时序」换成了「靠提交顺序」，属于正确性收紧。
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

  // 提交后下发：此时带新 key 的子列表已挂载、ref 已指向新实例；被更新一代顶掉的载荷直接丢弃。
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
