import { useEffect, useMemo, useState } from 'react'
import Search from '../Views/Search'
import SongList from '../Views/SongList'
import Mylist from '../Views/Mylist'
import Leaderboard from '../Views/Leaderboard'
import Setting from '../Views/Setting'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import OnlinePlaylist from '../Views/OnlinePlaylist'
import OnlineDrive from '../Views/OnlineDrive'
import XiaoaiSpeaker from '../Views/XiaoaiSpeaker'
import LocalMusic from '../Views/LocalMusic'

const Main = () => {
  const [id, setId] = useState(commonState.navActiveId)

  useEffect(() => {
    console.log('[RotTrace] 横屏 Main 已挂载', { id: commonState.navActiveId })
    return () => console.log('[RotTrace] 横屏 Main 已卸载', { id: commonState.navActiveId })
  }, [])

  useEffect(() => {
    console.log('[RotTrace] 横屏 Main 当前页', { id, navActiveId: commonState.navActiveId })
  }, [id])

  useEffect(() => {
    const handleUpdate = (id: CommonState['navActiveId']) => {
      requestAnimationFrame(() => {
        setId(id)
      })
    }
    global.state_event.on('navActiveIdUpdated', handleUpdate)
    return () => {
      global.state_event.off('navActiveIdUpdated', handleUpdate)
    }
  }, [])

  const component = useMemo(() => {
    switch (id) {
      case 'nav_my_playlist':
      case 'nav_tx_playlist':
      case 'nav_kg_playlist':
        return <OnlinePlaylist />
      case 'nav_songlist':
        return <SongList />
      case 'nav_top':
        return <Leaderboard />
      case 'nav_onedrive':
      case 'nav_webdav':
        return <OnlineDrive />
      case 'nav_love':
        return <Mylist />
      case 'nav_xiaoai':
        return <XiaoaiSpeaker />
      case 'nav_local_music':
        return <LocalMusic />
      case 'nav_setting':
        return <Setting />
      case 'nav_search':
      default:
        return <Search />
    }
  }, [id])

  return component
}

export default Main
