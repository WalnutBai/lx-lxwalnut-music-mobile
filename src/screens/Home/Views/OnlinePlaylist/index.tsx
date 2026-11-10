import { memo, useCallback, useEffect, useState } from 'react'

import { setNavActiveId } from '@/core/common'
import SlideInFromRight from '@/components/common/SlideInFromRight'
// 背景 + 蒙版：与下载页同一套（`DownloadManager` 也是用它）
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
  /**
   * 歌单详情是否挂载。
   *
   * ⚠️ 2026-11-07 换成**首页/榜单同一套**转场（用户报「我的页展开歌单明显更卡」）：
   * 之前这里是自己写的 `Animated.timing` + 一层 `PageContent`（背景图 + 模糊）。
   * 首页用的是 `SlideInFromRight`（reanimated，UI 线程跑，动画期间还会
   * `renderToHardwareTextureAndroid` 把整页烘成纹理），背景只是一层实色
   * `c-main-background`。两边的开销差一个量级，所以才明显卡。
   * 现在这里直接用同一个组件、同一种背景，动效与首页/榜单完全一致。
   */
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

  /** 关闭动画播完后由 `SlideInFromRight` 调用 */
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
      <MyPage onOpenPlaylist={openPlaylist} onOpenMylist={openMylistLanding} onOpenNav={openNav} />
      {mylistOpen ? (
        <SlideInFromRight onClosed={handleClosed}>
          {(close) => (
            /*
              ⚠️ 必须用 `PageContent`，不能用一层 `c-main-background`（2026-11-08 用户报
              「我的页蒙版不见了、能透出下一个界面」）。
              原因是 `c-main-background` 本身带透明度（主题里是 #0000001F 这类值，≈12%），
              单垫它等于"几乎全透明"，下面那层页面会直接透上来。
              下载页之所以正常，就是因为 `DownloadManager` 自己包了 `PageContent`
              （背景图 + 蒙版都在里面）。
              性能不会因此回退：外层是 `SlideInFromRight`，动画期间会把整页
              （含这层背景）光栅化成硬件纹理，只做平移。
            */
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
