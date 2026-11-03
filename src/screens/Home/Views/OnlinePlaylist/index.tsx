import { memo, useCallback, useState } from 'react'
import { setNavActiveId } from '@/core/common'

import Mylist from '../Mylist'
import MyPage from '../../Vertical/MyPage'

const V3MinePage = memo(() => {
  const [mylistOpen, setMylistOpen] = useState(false)
  const [pendingListId, setPendingListId] = useState<string | null>(null)

  const openPlaylist = useCallback((listId: string) => {
    if (__DEV__) console.log(`[V3MinePage] 打开歌单 listId=${listId}`)
    setPendingListId(listId)
    setMylistOpen(true)
  }, [])

  const openMylistLanding = useCallback(() => {
    setPendingListId(null)
    setMylistOpen(true)
  }, [])

  const closeMylist = useCallback(() => {
    setMylistOpen(false)
    setPendingListId(null)
  }, [])

  const openNav = useCallback((navId: string) => {
    setNavActiveId(navId as never)
  }, [])

  if (mylistOpen) return <Mylist onExit={closeMylist} initialListId={pendingListId} />

  return (
    <MyPage onOpenPlaylist={openPlaylist} onOpenMylist={openMylistLanding} onOpenNav={openNav} />
  )
})

export default memo(() => <V3MinePage />)
