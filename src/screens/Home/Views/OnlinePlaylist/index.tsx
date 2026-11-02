import { memo, useCallback, useState } from 'react'
import { setNavActiveId } from '@/core/common'
import { requestOpenMyList } from '@/core/openMyListRequest'
import type { NAV_ID_Type } from '@/config/constant'
import Mylist from '../Mylist'
import MyPage from '../../Vertical/MyPage'

const V3_NAV_IDS: NAV_ID_Type[] = [
  'nav_love',
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

const V3MinePage = memo(() => {
  const [mylistOpen, setMylistOpen] = useState(false)
  const [pendingListId, setPendingListId] = useState<string | null>(null)

  const openPlaylist = useCallback((listId: string) => {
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
    <MyPage
      onOpenPlaylist={openPlaylist}
      onOpenMylist={openMylistLanding}
      onOpenNav={openNav}
    />
  )
})

export default memo(() => <V3MinePage />)
