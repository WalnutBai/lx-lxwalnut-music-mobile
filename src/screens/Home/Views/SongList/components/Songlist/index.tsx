import { useRef, forwardRef, useImperativeHandle } from 'react'
import { type ListInfoItem } from '@/store/songlist/state'
import List, { type ListProps, type ListType, type Status } from './List'

export interface SonglistProps {
  onRefresh: ListProps['onRefresh']
  onLoadMore: ListProps['onLoadMore']
  onOpenDetail: (item: ListInfoItem, index: number) => void
  /** 双 Dock 折叠用（2026-10-30）：只透传，本组件不加工；内部由 `List` 与触底判据组合 */
  onScroll?: ListProps['onScroll']
  /** 滚动位置记忆的存储 key；不同界面共用本组件时必须各自独立，否则互相覆盖 */
  scrollPositionKey?: string
}

export interface SonglistType {
  setList: (list: ListInfoItem[], showSource?: boolean) => void
  setStatus: (val: Status) => void
  scrollToTop: () => void
}

export default forwardRef<SonglistType, SonglistProps>(
  ({ onRefresh, onLoadMore, onOpenDetail, scrollPositionKey, onScroll }, ref) => {
    const listRef = useRef<ListType>(null)

    useImperativeHandle(ref, () => ({
      setList(list, showSource) {
        listRef.current?.setList(list, showSource)
      },
      setStatus(val) {
        listRef.current?.setStatus(val)
      },
      scrollToTop() {
        listRef.current?.scrollToTop()
      },
    }))

    return (
      <List
        ref={listRef}
        onRefresh={onRefresh}
        onLoadMore={onLoadMore}
        onOpenDetail={onOpenDetail}
        onScroll={onScroll}
        scrollPositionKey={scrollPositionKey}
      />
    )
  }
)
