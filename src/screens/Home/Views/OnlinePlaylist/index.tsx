import { memo, useEffect, useState } from 'react'
import { getLastOnlinePlaylistNavId } from '@/core/common'
import type { NAV_ID_Type } from '@/config/constant'
import MyPlaylist from '../MyPlaylist'
import TxPlaylist from '../TxPlaylist'
import KgPlaylist from '../KgPlaylist'

export default memo(() => {
  const [activeNavId, setActiveNavId] = useState(getLastOnlinePlaylistNavId)

  useEffect(() => {
    const handleNavIdUpdate = (id: NAV_ID_Type) => {
      if (id === 'nav_my_playlist' || id === 'nav_tx_playlist' || id === 'nav_kg_playlist') {
        setActiveNavId(id)
      }
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    return () => global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
  }, [])

  if (activeNavId === 'nav_tx_playlist') return <TxPlaylist />
  if (activeNavId === 'nav_kg_playlist') return <KgPlaylist />
  return <MyPlaylist />
})
