import { useEffect, useMemo, useState } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import V4SearchPage from '../Vertical/SearchPage'
import V4HomePage from '../Vertical/HomePage'
import V4LeaderboardPage from '../Vertical/LeaderboardPage'
import SongList from '../Views/SongList'
import Setting from '../Views/Setting'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import OnlinePlaylist from '../Views/OnlinePlaylist'
import OnlineDrive from '../Views/OnlineDrive'
import XiaoaiSpeaker from '../Views/XiaoaiSpeaker'
import LocalMusic from '../Views/LocalMusic'
import PluginManagePage from '../Views/PluginManage'
import ThemePage from '../Views/Theme'
import DownloadPage from '../Views/Download'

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

  const splitLeaderboard = useSettingValue('common.splitLeaderboard')
  const component = useMemo(() => {
    switch (id) {
      case 'nav_my_playlist':
      case 'nav_tx_playlist':
      case 'nav_kg_playlist':
        return <OnlinePlaylist />
      case 'nav_songlist':
        return <SongList />
      case 'nav_top':
        return splitLeaderboard ? <V4LeaderboardPage fixedTab="boards" /> : <V4LeaderboardPage />
      case 'nav_plaza_songlist':
        return <V4LeaderboardPage fixedTab="playlists" />
      case 'nav_plugin_manage':
        return <PluginManagePage />
      case 'nav_theme':
        return <ThemePage />
      case 'nav_download':
        return <DownloadPage />
      case 'nav_onedrive':
      case 'nav_webdav':
        return <OnlineDrive />
      case 'nav_love':
        return <V4HomePage />
      case 'nav_xiaoai':
        return <XiaoaiSpeaker />
      case 'nav_local_music':
        return <LocalMusic />
      case 'nav_setting':
        return <Setting />
      case 'nav_search':
        return <V4SearchPage />
      default:
        return <V4SearchPage />
    }
  }, [id, splitLeaderboard])

  return component
}

export default Main
