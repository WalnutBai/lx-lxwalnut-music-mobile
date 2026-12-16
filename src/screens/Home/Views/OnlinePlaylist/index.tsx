import { memo, useCallback, useEffect, useState } from 'react'

import { setNavActiveId } from '@/core/common'
import SlideInFromRight from '@/components/common/SlideInFromRight'
import PageContent from '@/components/PageContent'

import Mylist from '../Mylist'
import MyPage from '../../Vertical/MyPage'
import {
  getActiveNavId,
  getPlayingListId,
  isOnlinePlaylistNav,
  isUserListKey,
  registerListLocator,
} from '@/core/listLocator'
import { logLocateInfo } from '@/core/listLocateLog'

const V3MinePage = memo(() => {
  const [pendingListId, setPendingListId] = useState<string | null>(null)
  const [mylistOpen, setMylistOpen] = useState(false)

  const openPlaylist = useCallback((listId: string) => {
    if (__DEV__) console.log(`[UI][mine_page] open_playlist listId=${listId}`)
    setPendingListId(listId)
    setMylistOpen(true)
  }, [])

  const openMylistLanding = useCallback(() => {
    setPendingListId(null)
    setMylistOpen(true)
  }, [])

  const handleClosed = useCallback(() => {
    setMylistOpen(false)
    setPendingListId(null)
  }, [])

  const openNav = useCallback((navId: string) => {
    setNavActiveId(navId as never)
  }, [])

  /*
    Fallback locator for the user's own lists (default / love / custom).
    The real scrolling lives in `Mylist`'s music list, which only exists after the
    list is opened — until then nothing would answer a long-press at all.
  */
  useEffect(() => {
    return registerListLocator(isUserListKey, {
      navId: () => {
        const current = getActiveNavId()
        return isOnlinePlaylistNav(current) ? current : 'nav_my_playlist'
      },
      // Always the last resort: a mounted music list (priority 10) must win.
      priority: -1,
      isActive: () => false,
      // Use the key the locator resolved (the preview-list fallback passes `default`) so a
      // search-queue key never turns into a phantom list page.
      activate: (_musicInfo, listId) => {
        const target = listId || getPlayingListId()
        if (!target) {
          logLocateInfo('mylist_locator: cannot resolve playing list id, abort open')
          return false
        }
        logLocateInfo(`mylist_locator: open list listId=${target}`)
        global.lx.jumpMyListPosition = true
        openPlaylist(target)
        return true
      },
      scroll: () => {},
    })
  }, [openPlaylist])

  return (
    <>
      <MyPage
        onOpenPlaylist={openPlaylist}
        onOpenMylist={openMylistLanding}
        onOpenNav={openNav}
        mylistOpen={mylistOpen}
      />
      {mylistOpen ? (
        <SlideInFromRight onClosed={handleClosed}>
          {(close) => (
            <PageContent>
              <Mylist onExit={close} initialListId={pendingListId} />
            </PageContent>
          )}
        </SlideInFromRight>
      ) : null}
    </>
  )
})

export default memo(() => <V3MinePage />)
