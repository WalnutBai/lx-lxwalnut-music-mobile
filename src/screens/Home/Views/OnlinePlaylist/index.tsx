import { memo, useCallback, useEffect, useState } from 'react'
import { getLastOnlinePlaylistNavId, setNavActiveId } from '@/core/common'
import { requestOpenMyList } from '@/core/openMyListRequest'
import type { NAV_ID_Type } from '@/config/constant'
import commonState from '@/store/common/state'
import MyPlaylist from '../MyPlaylist'
import TxPlaylist from '../TxPlaylist'
import KgPlaylist from '../KgPlaylist'
import Mylist from '../Mylist'
import MyPage from '../../Vertical/MyPage'
import { useSettingValue } from '@/store/setting/hook'

// 样式三（v3）把「我的列表」与网易、QQ、酷狗整合为同一个音乐库界面，这四个 id 共用一块渲染区域
const V3_NAV_IDS: NAV_ID_Type[] = [
  'nav_love',
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

/**
 * 样式三「音乐库」页 = 样式四「我的」页（2026-10-30 用户拍板）。
 *
 * 用户要求：「原本的音乐库变成了样式四的我的界面」，且旧内容（我的列表卡片页、平台歌单页
 * 网易/QQ/酷狗三个 tab）**直接不要了**。所以 v3 下这块渲染区域不再分派给
 * MyPlaylist / TxPlaylist / KgPlaylist，统一给 `Vertical/MyPage`。
 *
 * 歌单详情用**本组件的局部状态**，不再借 `navActiveId === 'nav_love'` 当标记：
 * `nav_love` 在 v3 已经改成「首页」入口（渲染样式四的 `HomePage`，见 `Vertical/Main.tsx`），
 * 两边抢同一个 id 会互相打脸。详情走法与样式四同构：
 * `requestOpenMyList(listId)` → 挂载消费 / `openMyList` 事件二选一（幂等），再挂上 `Mylist`。
 */
const V3MinePage = memo(() => {
  const [detailOpen, setDetailOpen] = useState(false)

  const openPlaylist = useCallback((listId: string) => {
    requestOpenMyList(listId)
    setDetailOpen(true)
    global.app_event.openMyList(listId)
  }, [])

  const closeDetail = useCallback(() => setDetailOpen(false), [])

  const openSettings = useCallback(() => {
    setNavActiveId('nav_setting')
  }, [])

  // 点开某个歌单后的详情视图；`onExit` 让「列表卡片总览里按返回」能回到「我的」页，
  // 否则会卡在一个没有入口的孤岛页上。
  // ⚠️ 这个提前 return 必须在**所有 hook 之后**：hook 不能写在条件分支后面。
  if (detailOpen) return <Mylist onExit={closeDetail} />

  return <MyPage onOpenSettings={openSettings} onOpenPlaylist={openPlaylist} />
})

export default memo(() => {
  const uiLayout = useSettingValue('list.uiLayout')
  const [activeNavId, setActiveNavId] = useState<NAV_ID_Type>(() => {
    if (uiLayout === 'v3') {
      // 横竖屏切换会让本组件整体卸载重挂，必须从全局 navActiveId 恢复当前界面。
      // 写死回 nav_love 会让界面跳回「我的列表」，而顶栏文字读的是 navActiveId（未变），两者对不上；
      // 且 navActiveId 仍是原值，setNavActiveId 的去重判断会让再次点击原界面失效。
      const currentId: NAV_ID_Type = commonState.navActiveId
      return V3_NAV_IDS.includes(currentId) ? currentId : 'nav_my_playlist'
    }
    return getLastOnlinePlaylistNavId()
  })

  useEffect(() => {
    const handleNavIdUpdate = (id: NAV_ID_Type) => {
      if (uiLayout === 'v3') {
        if (V3_NAV_IDS.includes(id)) {
          setActiveNavId(id)
        }
      } else {
        if (id === 'nav_my_playlist' || id === 'nav_tx_playlist' || id === 'nav_kg_playlist') {
          setActiveNavId(id)
        }
      }
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    return () => global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
  }, [uiLayout])

  if (uiLayout === 'v3') return <V3MinePage />
  if (activeNavId === 'nav_tx_playlist') return <TxPlaylist />
  if (activeNavId === 'nav_kg_playlist') return <KgPlaylist />
  return <MyPlaylist />
})
