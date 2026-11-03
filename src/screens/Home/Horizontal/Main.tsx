import { useEffect, useMemo, useState } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import SearchPage from '../Vertical/SearchPage'
import HomePage from '../Vertical/HomePage'
import LeaderboardPage from '../Vertical/LeaderboardPage'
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
      case 'nav_top':
        return splitLeaderboard ? <LeaderboardPage fixedTab="boards" /> : <LeaderboardPage />
      case 'nav_plaza_songlist':
        return <LeaderboardPage fixedTab="playlists" />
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
        return <HomePage />
      case 'nav_xiaoai':
        return <XiaoaiSpeaker />
      case 'nav_local_music':
        return <LocalMusic />
      case 'nav_setting':
        return <Setting />
      case 'nav_search':
        return <SearchPage />
      default:
        return <SearchPage />
    }
  }, [id, splitLeaderboard])

  return component
}

export default Main
