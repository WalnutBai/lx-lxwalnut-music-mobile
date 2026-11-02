import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react'
import { useSettingDetailTitle, useHideHomeHeader } from '@/store/common/hook'
import { Keyboard, View } from 'react-native'
import V4SearchPage from './SearchPage'
import V4HomePage from './HomePage'
import V4LeaderboardPage from './LeaderboardPage'
import SongList from '../Views/SongList'
import Mylist from '../Views/Mylist'
import Setting from '../Views/Setting'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import PagerView, {
  type PageScrollStateChangedNativeEvent,
  type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view'
import { getLastDriveNavId, getLastOnlinePlaylistNavId, setNavActiveId } from '@/core/common'
import { navigations } from '@/navigation'
import { openMv } from '@/core/mv'
import settingState from '@/store/setting/state'
import OnlinePlaylist from '../Views/OnlinePlaylist'
import { NAV_MENUS, SIDEBAR_NAV_IDS, type NAV_ID_Type } from '@/config/constant.ts'
import { useSettingValue } from '@/store/setting/hook.ts'
import { useTheme } from '@/store/theme/hook'
import OnlineDrive from '../Views/OnlineDrive'
import XiaoaiSpeaker from '../Views/XiaoaiSpeaker'
import LocalMusic from '../Views/LocalMusic'
import PluginManagePage from '../Views/PluginManage'
import ThemePage from '../Views/Theme'
import DownloadPage from '../Views/Download'
import Header, { isOwnHeaderPage } from './Header'
import { orderNavMenus } from '../sidebarNav'

const hideKeys = ['list.isShowAlbumName'] as Readonly<Array<keyof LX.AppSetting>>

const ONLINE_PLAYLIST_NAV_IDS: CommonState['navActiveId'][] = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]
const DRIVE_NAV_IDS: CommonState['navActiveId'][] = ['nav_onedrive', 'nav_webdav']

const SongListPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_songlist')
  const component = useMemo(() => <SongList />, [])
  useEffect(() => {
    let currentId: CommonState['navActiveId'] = commonState.navActiveId
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      currentId = id
      if (id == 'nav_songlist') {
        requestAnimationFrame(() => {
          setVisible(true)
        })
      }
    }
    const handleHide = () => {
      if (currentId != 'nav_setting') return
      setVisible(false)
    }
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (keys.some((k) => hideKeys.includes(k))) handleHide()
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('themeUpdated', handleHide)
    global.state_event.on('languageChanged', handleHide)
    global.state_event.on('configUpdated', handleConfigUpdated)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('themeUpdated', handleHide)
      global.state_event.off('languageChanged', handleHide)
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [])

  return visible ? component : null
  // return activeId == 1 || activeId == 0  ? SongList : null
}
const isMenuVisible = (id: NAV_ID_Type, navStatus: Partial<Record<NAV_ID_Type, boolean>>) =>
  id !== 'nav_play_history' && (id === 'nav_setting' || (navStatus[id] ?? true))
const LeaderboardPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_top')
  const component = useMemo(() => <V4LeaderboardPage />, [])
  useEffect(() => {
    let currentId: CommonState['navActiveId'] = commonState.navActiveId
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      currentId = id
      if (id == 'nav_top') {
        requestAnimationFrame(() => {
          setVisible(true)
        })
      }
    }
    const handleHide = () => {
      if (currentId != 'nav_setting') return
      setVisible(false)
    }
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (keys.some((k) => hideKeys.includes(k))) handleHide()
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('themeUpdated', handleHide)
    global.state_event.on('languageChanged', handleHide)
    global.state_event.on('configUpdated', handleConfigUpdated)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('themeUpdated', handleHide)
      global.state_event.off('languageChanged', handleHide)
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [])

  return visible ? component : null
}

const MylistPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_love')
  const component = useMemo(() => <Mylist />, [])
  useEffect(() => {
    let currentId: CommonState['navActiveId'] = commonState.navActiveId
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      currentId = id
      if (id == 'nav_love') {
        requestAnimationFrame(() => {
          setVisible(true)
        })
      }
    }
    const handleHide = () => {
      if (currentId != 'nav_setting') return
      setVisible(false)
    }
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (keys.some((k) => hideKeys.includes(k))) handleHide()
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('themeUpdated', handleHide)
    global.state_event.on('languageChanged', handleHide)
    global.state_event.on('configUpdated', handleConfigUpdated)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('themeUpdated', handleHide)
      global.state_event.off('languageChanged', handleHide)
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [])

  return visible ? component : null
}

const MyPlaylistPage = () => {
  const [visible, setVisible] = useState(ONLINE_PLAYLIST_NAV_IDS.includes(commonState.navActiveId))
  const component = useMemo(() => <OnlinePlaylist />, [])
  useEffect(() => {
    let currentId: CommonState['navActiveId'] = commonState.navActiveId
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      currentId = id
      if (ONLINE_PLAYLIST_NAV_IDS.includes(id)) {
        requestAnimationFrame(() => setVisible(true))
      }
    }
    const handleHide = () => {
      if (currentId != 'nav_setting') return
      setVisible(false)
    }
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (keys.some((key) => hideKeys.includes(key))) handleHide()
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('themeUpdated', handleHide)
    global.state_event.on('languageChanged', handleHide)
    global.state_event.on('configUpdated', handleConfigUpdated)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('themeUpdated', handleHide)
      global.state_event.off('languageChanged', handleHide)
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [])

  return visible ? component : null
}

const OnlineDrivePage = () => {
  const [visible, setVisible] = useState(DRIVE_NAV_IDS.includes(commonState.navActiveId))
  const component = useMemo(() => <OnlineDrive />, [])
  useEffect(() => {
    let currentId: CommonState['navActiveId'] = commonState.navActiveId
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      currentId = id
      if (DRIVE_NAV_IDS.includes(id)) requestAnimationFrame(() => setVisible(true))
    }
    const handleHide = () => {
      if (currentId != 'nav_setting') return
      setVisible(false)
    }
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (keys.some((key) => hideKeys.includes(key))) handleHide()
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('themeUpdated', handleHide)
    global.state_event.on('languageChanged', handleHide)
    global.state_event.on('configUpdated', handleConfigUpdated)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('themeUpdated', handleHide)
      global.state_event.off('languageChanged', handleHide)
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [])

  return visible ? component : null
}

const XiaoaiSpeakerPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_xiaoai')
  const component = useMemo(() => <XiaoaiSpeaker />, [])
  useEffect(() => {
    let currentId: CommonState['navActiveId'] = commonState.navActiveId
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      currentId = id
      if (id == 'nav_xiaoai') {
        requestAnimationFrame(() => {
          setVisible(true)
        })
      }
    }
    const handleHide = () => {
      if (currentId != 'nav_setting') return
      setVisible(false)
    }
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (keys.some((k) => hideKeys.includes(k))) handleHide()
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('themeUpdated', handleHide)
    global.state_event.on('languageChanged', handleHide)
    global.state_event.on('configUpdated', handleConfigUpdated)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('themeUpdated', handleHide)
      global.state_event.off('languageChanged', handleHide)
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [])

  return visible ? component : null
}

const LocalMusicPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_local_music')
  const component = useMemo(() => <LocalMusic toolsTarget="header" />, [])
  useEffect(() => {
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      if (id == 'nav_local_music') {
        requestAnimationFrame(() => {
          setVisible(true)
        })
      }
    }
    const handleHide = () => {
      setVisible(false)
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    global.state_event.on('themeUpdated', handleHide)
    global.state_event.on('languageChanged', handleHide)
    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
      global.state_event.off('themeUpdated', handleHide)
      global.state_event.off('languageChanged', handleHide)
    }
  }, [])

  return visible ? component : null
}

const SettingPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_setting')
  const component = useMemo(() => <Setting />, [])
  useEffect(() => {
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      if (id == 'nav_setting') {
        requestAnimationFrame(() => {
          setVisible(true)
        })
      }
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
    }
  }, [])
  return visible ? component : null
}


const Main = () => {
  const settingDetailTitle = useSettingDetailTitle()
  const isFullscreenDetail = useHideHomeHeader()
  const pagerViewRef = useRef<ComponentRef<typeof PagerView>>(null)
  const [activeNavId, setActiveNavIdState] = useState(commonState.navActiveId)

  useEffect(() => {
    return () => {}
  }, [])
  const navStatus = useSettingValue('common.navStatus')
  const splitLeaderboard = useSettingValue('common.splitLeaderboard')

  const visibleNavs = useMemo(() => {
    /*
      ⚠️ id 来源 = **静态清单** `SIDEBAR_NAV_IDS`，不再读持久化的 `common.navOrder`。
      `navOrder` 存在盘上、不会被新版本重写，所以"新加的页面"在老设备上永远不出现
      （2026-11-02：`nav_download` 就是这么变成白屏的 —— 抽屉有行、pager 没页）。
      页序仍由 `orderNavMenus` 的分组 + 固定序决定，`navStatus` 继续管显隐。
    */
    // `SIDEBAR_NAV_IDS` 里本来就没有 tx/kg/webdav 这些"同一页的别名"，无需再排
    const menus = SIDEBAR_NAV_IDS.filter((id) => {
      if (id === 'nav_songlist') return false
      if (id === 'nav_plaza_songlist' && !splitLeaderboard) return false
      return true
    })
      .map((id) => NAV_MENUS.find((menu) => menu.id === id))
      .filter((menu): menu is (typeof NAV_MENUS)[number] => menu !== undefined)
      .filter((menu) => isMenuVisible(menu.id, navStatus))
    return orderNavMenus(menus)
  }, [navStatus, splitLeaderboard])

  const { viewMap, indexMap } = useMemo(() => {
    const viewMap: Partial<Record<NAV_ID_Type, number>> = {}
    const indexMap: NAV_ID_Type[] = []
    visibleNavs.forEach((nav, index) => {
      viewMap[nav.id] = index
      indexMap.push(nav.id)
    })
    const onlineIndex = viewMap.nav_my_playlist
    if (onlineIndex != null) {
      viewMap.nav_tx_playlist = onlineIndex
      viewMap.nav_kg_playlist = onlineIndex
    }
    const driveIndex = viewMap.nav_onedrive
    if (driveIndex != null) viewMap.nav_webdav = driveIndex
    return { viewMap, indexMap }
  }, [visibleNavs])

  const getInitialIndex = () => {
    let idx = viewMap[commonState.navActiveId]
    if (idx == null && visibleNavs.length > 0) {
      idx = 0
    }
    return idx ?? 0
  }
  const activeIndexRef = useRef(getInitialIndex())

  const onPageSelected = useCallback(
    ({ nativeEvent }: PagerViewOnPageSelectedEvent) => {
      activeIndexRef.current = nativeEvent.position
      const selectedId = indexMap[activeIndexRef.current]
      const onlineNavIds: NAV_ID_Type[] = [
        'nav_love',
        'nav_my_playlist',
        'nav_tx_playlist',
        'nav_kg_playlist',
      ]
      const driveNavIds: NAV_ID_Type[] = ['nav_onedrive', 'nav_webdav']
      const isSamePageAsSelected = viewMap[commonState.navActiveId] === viewMap[selectedId]
      const targetId =
        selectedId === 'nav_my_playlist'
          ? isSamePageAsSelected && onlineNavIds.includes(commonState.navActiveId)
            ? commonState.navActiveId
            : getLastOnlinePlaylistNavId()
          : selectedId === 'nav_onedrive'
            ? isSamePageAsSelected && driveNavIds.includes(commonState.navActiveId)
              ? commonState.navActiveId
              : getLastDriveNavId()
            : selectedId

      setActiveNavIdState(targetId)
      if (targetId !== commonState.navActiveId) setNavActiveId(targetId)
    },
    [indexMap, viewMap]
  )
  const onPageScrollStateChanged = useCallback(
    ({ nativeEvent }: PageScrollStateChangedNativeEvent) => {
      Keyboard.dismiss()
      const idle = nativeEvent.pageScrollState == 'idle'
      if (global.lx.homePagerIdle != idle) global.lx.homePagerIdle = idle
    },
    []
  )

  const pagerSwipeEnabled = !!settingState.setting['common.homePageScroll']
  useEffect(() => {
    const enabled =
      pagerSwipeEnabled &&
      !isFullscreenDetail &&
      !settingDetailTitle &&
      commonState.navActiveId !== 'nav_play_history'
    pagerViewRef.current?.setScrollEnabled(enabled)
    if (__DEV__) {
      console.log(`[pager] scrollEnabled=${enabled} pagerSwipeEnabled=${pagerSwipeEnabled}`)
    }
  }, [isFullscreenDetail, settingDetailTitle, pagerSwipeEnabled])

  useEffect(() => {
    let index = viewMap[commonState.navActiveId]
    if (index == null && visibleNavs.length > 0) {
      index = 0
      activeIndexRef.current = index
      if (visibleNavs[0]) {
        setNavActiveId(visibleNavs[0].id)
      }
    } else if (index != null) {
      activeIndexRef.current = index
      pagerViewRef.current?.setPageWithoutAnimation(index)
    }
  }, [viewMap, visibleNavs])

  useEffect(() => {
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (keys.includes('common.navStatus')) {
        const isActiveVisible = isMenuVisible(commonState.navActiveId, navStatus)
        if (!isActiveVisible && visibleNavs.length > 0) {
          setNavActiveId(visibleNavs[0].id)
        }
      }
    }
    global.state_event.on('configUpdated', handleConfigUpdated)
    return () => {
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [navStatus, visibleNavs])

  useEffect(() => {
    const handleUpdate = (id: CommonState['navActiveId']) => {
      setActiveNavIdState(id)
      pagerViewRef.current?.setScrollEnabled(
        !isFullscreenDetail &&
          !settingDetailTitle &&
          !!settingState.setting['common.homePageScroll'] &&
          id !== 'nav_play_history'
      )
      let index = viewMap[id]
      if (index == null && visibleNavs.length > 0) {
        index = 0
      }
      if (index != null && activeIndexRef.current !== index) {
        /*
          切页动画（2026-11-02 用户："点侧栏的东西，整个屏幕应该直接向左侧平移，右边展开目标页"）。

          上游 MusicFree 用 native-stack 的 `animation: 'slide_from_right'` + `animationDuration: 100`
          （`参考项目/MusicFree/src/entry/index.tsx:94-100`）—— 关键是：
          **它永远只滑一屏**（旧屏左移出去、新页从右推入），跟"目标页离得多远"无关，
          绝不会把中间那些页面依次划过去。

          所以这里不能直接 `setPage(目标)`：PagerView 的平滑滚动会**真的**滚过
          起点到目标之间的每一页 —— 用户 2026-11-02 报的「怎么直接跳过下载那个界面」
          就是这个：中间页被高速划过去了（≥2 屏时非常明显）。

          做法：距离 > 1 屏时，先**无动画**挪到目标旁边一格，下一帧再滑最后这一格 ——
          于是无论点哪个入口，看到的都只有「一屏的左移」，与上游同构。
        */
        const from = activeIndexRef.current
        const pager = pagerViewRef.current
        if (pager) {
          if (Math.abs(index - from) > 1) {
            pager.setPageWithoutAnimation(index > from ? index - 1 : index + 1)
          }
          requestAnimationFrame(() => {
            pagerViewRef.current?.setPage(index)
          })
        }
        activeIndexRef.current = index
      }
    }
    const handleConfigUpdate = (
      keys: Array<keyof LX.AppSetting>,
      setting: Partial<LX.AppSetting>
    ) => {
      if (!keys.includes('common.homePageScroll')) return
      pagerViewRef.current?.setScrollEnabled(
        !isFullscreenDetail &&
          !settingDetailTitle &&
          !!setting['common.homePageScroll'] &&
          commonState.navActiveId !== 'nav_play_history'
      )
    }

    global.state_event.on('navActiveIdUpdated', handleUpdate)
    global.state_event.on('configUpdated', handleConfigUpdate)
    return () => {
      global.state_event.off('navActiveIdUpdated', handleUpdate)
      global.state_event.off('configUpdated', handleConfigUpdate)
    }
  }, [viewMap, visibleNavs, settingDetailTitle, isFullscreenDetail])

  const pages = useMemo(() => {
    const pageComponents: Partial<Record<NAV_ID_Type, ReactNode>> = {
      nav_search: <V4SearchPage />,
      nav_songlist: <SongListPage />,
      nav_plugin_manage: <PluginManagePage />,
      // 主题管理：从设置页整组移出的独立 pager 页（2026-11-02 用户要求，对齐插件管理）
      nav_theme: <ThemePage />,
      // 下载管理：侧栏独立 pager 页（2026-11-03，原本是 push 出来的蒙版窗口）
      nav_download: <DownloadPage />,
      nav_top: splitLeaderboard ? (
        <V4LeaderboardPage fixedTab="boards" />
      ) : (
        <V4LeaderboardPage />
      ),
      nav_plaza_songlist: <V4LeaderboardPage fixedTab="playlists" />,
      nav_love: (
        <V4HomePage
            onOpenArtist={(artist) => {
              const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
              if (!componentId) return
              navigations.pushArtistDetailScreen(componentId, {
                id: artist.id,
                mid: artist.mid,
                name: artist.name,
                picUrl: artist.cover,
                source: artist.source,
              })
            }}
            onOpenAlbum={(album) => {
              const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
              if (!componentId) return
              navigations.pushAlbumDetailScreen(componentId, {
                id: album.id,
                name: album.name,
                author: album.artist,
                source: album.source,
              })
            }}
            onOpenMv={(mv) => {
              void openMv(
                {
                  platform: mv.source === 'tx' ? 'tx' : mv.source === 'kg' ? 'kg' : 'wy',
                  id: String(mv.id),
                  songName: mv.name,
                  singerName: mv.artist,
                },
                { title: mv.name, artist: mv.artist }
              )
            }}
          />
      ),
      nav_my_playlist: <OnlinePlaylist />,
      nav_onedrive: <OnlineDrive />,
      nav_xiaoai: <XiaoaiSpeakerPage />,
      nav_local_music: <LocalMusicPage />,
      nav_setting: <SettingPage />,
    }

    return visibleNavs.map((nav) => (
      <View collapsable={false} key={nav.id} style={styles.pageStyle}>
        {isOwnHeaderPage(nav.id) ? null : <Header navId={nav.id} />}
        <View collapsable={false} style={styles.pageBody}>
          {pageComponents[nav.id] ?? null}
        </View>
      </View>
    ))
  }, [visibleNavs, splitLeaderboard])

  return (
    <View style={styles.container}>
      <PagerView
        ref={pagerViewRef}
        initialPage={activeIndexRef.current}
        offscreenPageLimit={Math.max(visibleNavs.length, 1)}
        onPageSelected={onPageSelected}
        onPageScrollStateChanged={onPageScrollStateChanged}
        scrollEnabled={
          pagerSwipeEnabled &&
          !isFullscreenDetail &&
          !settingDetailTitle &&
          activeNavId !== 'nav_play_history'
        }
        style={styles.pagerView}
      >
        {pages}
      </PagerView>
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  pagerView: {
    flex: 1,
    overflow: 'hidden',
  },
  pageStyle: {
    // alignItems: 'center',
    // padding: 20,
  },
  pageBody: {
    flex: 1,
  },
})

export default Main
