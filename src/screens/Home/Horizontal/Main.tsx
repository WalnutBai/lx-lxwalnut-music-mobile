import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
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

type NavId = CommonState['navActiveId']

/*
  Aliases share one screen, exactly like the vertical pager's `viewMap`: QQ / KuGou "my
  playlists" are the same page, so they must not mount a second copy that would fetch the
  account data again.
*/
const pageKeyOf = (navId: NavId): NavId => {
  if (navId === 'nav_tx_playlist' || navId === 'nav_kg_playlist') return 'nav_my_playlist'
  if (navId === 'nav_webdav') return 'nav_onedrive'
  return navId
}

const Main = () => {
  const [id, setId] = useState(() => pageKeyOf(commonState.navActiveId))
  /*
    A visited page stays mounted (hidden with `display: none`). This surface used to render
    only the active page, so every tab switch unmounted it: going back to the home feed
    rebuilt the whole list from scratch and flashed a loading skeleton even though the data
    was already in memory.
  */
  const [mountedIds, setMountedIds] = useState<NavId[]>(() => [pageKeyOf(commonState.navActiveId)])

  useEffect(() => {
    const handleUpdate = (navId: NavId) => {
      requestAnimationFrame(() => {
        setId(pageKeyOf(navId))
      })
    }
    global.state_event.on('navActiveIdUpdated', handleUpdate)
    return () => {
      global.state_event.off('navActiveIdUpdated', handleUpdate)
    }
  }, [])

  useEffect(() => {
    setMountedIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
  }, [id])

  const splitLeaderboard = useSettingValue('common.splitLeaderboard')
  const pages = useMemo(() => {
    const map: Partial<Record<NavId, ReactNode>> = {
      nav_love: <HomePage />,
      nav_search: <SearchPage />,
      nav_top: splitLeaderboard ? <LeaderboardPage fixedTab="boards" /> : <LeaderboardPage />,
      nav_plaza_songlist: <LeaderboardPage fixedTab="playlists" />,
      nav_my_playlist: <OnlinePlaylist />,
      nav_onedrive: <OnlineDrive />,
      nav_xiaoai: <XiaoaiSpeaker />,
      nav_local_music: <LocalMusic />,
      nav_plugin_manage: <PluginManagePage />,
      nav_theme: <ThemePage />,
      nav_download: <DownloadPage />,
      nav_setting: <Setting />,
    }
    return map
  }, [splitLeaderboard])

  return (
    <View style={styles.container}>
      {mountedIds.map((navId) => (
        <View
          key={navId}
          style={[styles.page, navId === id ? null : styles.hidden]}
          pointerEvents={navId === id ? 'auto' : 'none'}
        >
          {pages[navId] ?? null}
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  page: { ...StyleSheet.absoluteFillObject },
  hidden: { display: 'none' },
})

export default Main
