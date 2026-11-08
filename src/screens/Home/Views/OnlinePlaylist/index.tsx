import { memo, useCallback, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { setNavActiveId } from '@/core/common'
import SlideInFromRight from '@/components/common/SlideInFromRight'
import { useTheme } from '@/store/theme/hook'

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
  const theme = useTheme()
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
            <View
              style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-main-background'] }]}
            >
              <Mylist onExit={close} initialListId={pendingListId} />
            </View>
          )}
        </SlideInFromRight>
      ) : null}
    </>
  )
})

export default memo(() => <V3MinePage />)
