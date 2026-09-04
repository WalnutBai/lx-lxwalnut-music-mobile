import { memo, useEffect, useState } from 'react'
import { getLastOnlinePlaylistNavId } from '@/core/common'
import type { NAV_ID_Type } from '@/config/constant'
import MyPlaylist from '../MyPlaylist'
import TxPlaylist from '../TxPlaylist'
import KgPlaylist from '../KgPlaylist'
import Mylist from '../Mylist'
import { useSettingValue } from '@/store/setting/hook'

export default memo(() => {
  const uiLayout = useSettingValue('list.uiLayout')
  const [activeNavId, setActiveNavId] = useState<NAV_ID_Type>(() =>
    uiLayout === 'v3' ? 'nav_love' : getLastOnlinePlaylistNavId()
  )

  useEffect(() => {
    const handleNavIdUpdate = (id: NAV_ID_Type) => {
      if (uiLayout === 'v3') {
        if (id === 'nav_love' || id === 'nav_my_playlist' || id === 'nav_tx_playlist' || id === 'nav_kg_playlist') {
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
