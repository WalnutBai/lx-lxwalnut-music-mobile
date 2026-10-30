import { useEffect, useMemo, useState } from 'react'
import Search from '../Views/Search'
import V4SearchPage from '../Vertical/SearchPage'
import V4HomePage from '../Vertical/HomePage'
import V4LeaderboardPage from '../Vertical/LeaderboardPage'
import { useSettingValue } from '@/store/setting/hook'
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
    return () => {}
  }, [])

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

  // 样式三的搜索页 = 样式四的搜索页（2026-10-30 用户要求，同竖屏 `Vertical/Main.tsx`）
  const uiLayout = useSettingValue('list.uiLayout')

  const component = useMemo(() => {
    switch (id) {
      case 'nav_my_playlist':
      case 'nav_tx_playlist':
      case 'nav_kg_playlist':
        return <OnlinePlaylist />
      case 'nav_songlist':
        return <SongList />
      case 'nav_top':
        // v3 的「榜单」入口打开样式四的榜单页（2026-10-30 用户要求）
        return uiLayout === 'v3' ? <V4LeaderboardPage /> : <Leaderboard />
      case 'nav_onedrive':
      case 'nav_webdav':
        return <OnlineDrive />
      case 'nav_love':
        // v3 的「首页」入口打开样式四的首页（2026-10-30 用户要求）
        return uiLayout === 'v3' ? <V4HomePage /> : <Mylist />
      case 'nav_xiaoai':
        return <XiaoaiSpeaker />
      case 'nav_local_music':
        return <LocalMusic />
      case 'nav_setting':
        return <Setting />
      case 'nav_search':
        return uiLayout === 'v3' ? <V4SearchPage /> : <Search />
      default:
        return <Search />
    }
  }, [id, uiLayout])

  return component
}

export default Main
