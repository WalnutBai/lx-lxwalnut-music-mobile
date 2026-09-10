import { memo, useEffect, useState } from 'react'
import { getLastOnlinePlaylistNavId } from '@/core/common'
import type { NAV_ID_Type } from '@/config/constant'
import commonState from '@/store/common/state'
import MyPlaylist from '../MyPlaylist'
import TxPlaylist from '../TxPlaylist'
import KgPlaylist from '../KgPlaylist'
import Mylist from '../Mylist'
import { useSettingValue } from '@/store/setting/hook'

// 样式三（v3）把「我的列表」与网易、QQ、酷狗整合为同一个音乐库界面，这四个 id 共用一块渲染区域
const V3_NAV_IDS: NAV_ID_Type[] = [
  'nav_love',
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

export default memo(() => {
  const uiLayout = useSettingValue('list.uiLayout')
  const [activeNavId, setActiveNavId] = useState<NAV_ID_Type>(() => {
    if (uiLayout === 'v3') {
      // 横竖屏切换会让本组件整体卸载重挂，必须从全局 navActiveId 恢复当前界面。
      // 写死回 nav_love 会让界面跳回「我的列表」，而顶栏文字读的是 navActiveId（未变），两者对不上；
      // 且 navActiveId 仍是原值，setNavActiveId 的去重判断会让再次点击原界面失效。
      const currentId: NAV_ID_Type = commonState.navActiveId
      return V3_NAV_IDS.includes(currentId) ? currentId : 'nav_love'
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

  if (activeNavId === 'nav_love' && uiLayout === 'v3') return <Mylist />
  if (activeNavId === 'nav_tx_playlist') return <TxPlaylist />
  if (activeNavId === 'nav_kg_playlist') return <KgPlaylist />
  return <MyPlaylist />
})
