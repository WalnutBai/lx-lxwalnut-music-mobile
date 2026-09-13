import { useEffect, useRef } from 'react'

import { type Source } from '@/store/songlist/state'
import List, { type ListProps, type ListType } from './List'

export default () => {
  const listRef = useRef<ListType>(null)

  useEffect(() => {
    const handleShow = (source: Source, id: string) => {
      listRef.current?.loadTag(source, id)
    }
    global.app_event.on('showSonglistTagList', handleShow)
    return () => global.app_event.off('showSonglistTagList', handleShow)
  }, [])

  const handleTagChange: ListProps['onTagChange'] = (name, id) => {
    global.app_event.hideSonglistTagList()
    global.app_event.songlistTagInfoChange(name, id)
  }

  return <List ref={listRef} onTagChange={handleTagChange} />
}
