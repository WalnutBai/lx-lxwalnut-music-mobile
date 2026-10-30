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
import Search from '../Views/Search'
import V4SearchPage from './SearchPage'
import V4HomePage from './HomePage'
import V4LeaderboardPage from './LeaderboardPage'
import SongList from '../Views/SongList'
import Mylist from '../Views/Mylist'
import Leaderboard from '../Views/Leaderboard'
import Setting from '../Views/Setting'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import PagerView, {
  type PageScrollStateChangedNativeEvent,
  type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view'
import { getLastDriveNavId, getLastOnlinePlaylistNavId, setNavActiveId } from '@/core/common'
import { navigations } from '@/navigation'
import settingState from '@/store/setting/state'
import OnlinePlaylist from '../Views/OnlinePlaylist'
import { NAV_MENUS, type NAV_ID_Type } from '@/config/constant.ts'
import { useSettingValue } from '@/store/setting/hook.ts'
import { useTheme } from '@/store/theme/hook'
import OnlineDrive from '../Views/OnlineDrive'
import XiaoaiSpeaker from '../Views/XiaoaiSpeaker'
import LocalMusic from '../Views/LocalMusic'

const hideKeys = ['list.isShowAlbumName'] as Readonly<Array<keyof LX.AppSetting>>

const ONLINE_PLAYLIST_NAV_IDS: CommonState['navActiveId'][] = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]
const DRIVE_NAV_IDS: CommonState['navActiveId'][] = ['nav_onedrive', 'nav_webdav']

const SearchPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_search')
  const component = useMemo(() => <Search />, [])
  useEffect(() => {
    let currentId: CommonState['navActiveId'] = commonState.navActiveId
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      currentId = id
      if (id == 'nav_search') {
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
  const component = useMemo(() => <Leaderboard />, [])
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
  const component = useMemo(() => <LocalMusic />, [])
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

/**
 * 样式三「首页」入口 = 样式四 `HomePage`（2026-10-30 用户要求）。
 *
 * 必须接线顶栏动作：`HomePage` 的顶栏是 `onOpenAnalytics || onOpenDownloads || onOpenSettings`
 * 才渲染的，而侧边栏汉堡按钮就长在那条顶栏里（`DrawerMenuButton`）—— 不接线的话页面连标题都不出，
 * 用户也没有抽屉入口。
 * 下钻（专辑 / 歌手 / MV）与「更多榜单」暂不接：`HomePage` 对未接线的回调是「不响应」，不会崩。
 */
const V3HomePage = () => {
  const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
  return (
    <V4HomePage
      onOpenAnalytics={() => {
        if (componentId) navigations.pushPlayStatsScreen(componentId)
      }}
      onOpenDownloads={() => {
        if (componentId) navigations.pushDownloadManagerScreen(componentId)
      }}
      onOpenSettings={() => setNavActiveId('nav_setting')}
    />
  )
}

const Main = () => {
  const settingDetailTitle = useSettingDetailTitle()
  // 整屏覆盖的子页面（歌单详情等）打开时，横向翻页也必须禁用（竖屏详情页是铺满全屏的）：
  // 否则在详情里左右滑就会切到别的导航页，详情层却还挂在原来那页上，页面完全不独立。
  const isFullscreenDetail = useHideHomeHeader()
  const pagerViewRef = useRef<ComponentRef<typeof PagerView>>(null)
  const [activeNavId, setActiveNavIdState] = useState(commonState.navActiveId)

  useEffect(() => {
    return () => {}
  }, [])
  const navStatus = useSettingValue('common.navStatus')
  const navOrder = useSettingValue('common.navOrder')
  const uiLayout = useSettingValue('list.uiLayout')

  const visibleNavs = useMemo(() => {
    const isV2OrV3 = uiLayout === 'v2' || uiLayout === 'v3'
    return (navOrder || [])
      .filter((id) => {
        if (id === 'nav_tx_playlist' || id === 'nav_kg_playlist' || id === 'nav_webdav')
          return false
        // v2 把「本地音乐」收进音乐库；v3 从 2026-10-31 起把它放成独立入口（`nav_local_music`）
        if (uiLayout === 'v2' && id === 'nav_local_music') return false
        // v2 的排行榜也收在别处；v3 的榜单走 `nav_top`，渲染的是样式四榜单页（见下方 pages 表）
        if (uiLayout === 'v2' && id === 'nav_top') return false
        if (isV2OrV3 && id === 'nav_songlist') return false
        return true
      })
      .map((id) => NAV_MENUS.find((menu) => menu.id === id))
      .filter((menu): menu is (typeof NAV_MENUS)[number] => menu !== undefined)
      .filter((menu) => isMenuVisible(menu.id, navStatus))
  }, [navStatus, navOrder, uiLayout])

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
      // ⚠️ v3 不再把 nav_love 重定向到音乐库页：它现在是「首页」入口，渲染样式四 `HomePage`，
      // 有自己的 pager 页。歌单详情改用 `OnlinePlaylist` 内部的局部状态（不再借 nav_love 当标记）。
    }
    const driveIndex = viewMap.nav_onedrive
    if (driveIndex != null) viewMap.nav_webdav = driveIndex
    return { viewMap, indexMap }
  }, [visibleNavs, uiLayout])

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
      // sticky（保留组内当前 id）只适用于「抽屉重复点同组入口」——当前 id 与目标页是同一个 pager 页。
      // 若当前 id 在另一页（如从「我的列表」滑到「在线歌单」页），这是真实翻页，必须落到 selectedId，
      // 否则 store 的 navActiveId 不更新，顶栏标题会停留在来源页（2026-09-26 实测 bug）。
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

  // 整屏覆盖层开合时同步一次：关闭后要恢复用户设置的翻页能力。
  useEffect(() => {
    pagerViewRef.current?.setScrollEnabled(
      !isFullscreenDetail &&
        !settingDetailTitle &&
        !!settingState.setting['common.homePageScroll'] &&
        commonState.navActiveId !== 'nav_play_history'
    )
  }, [isFullscreenDetail, settingDetailTitle])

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
        activeIndexRef.current = index
        pagerViewRef.current?.setPageWithoutAnimation(index)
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
      // 样式三的搜索页 = 样式四的搜索页（2026-10-30 用户要求，旧的 `Views/Search` 不再进 v3）。
      // 那页自带状态栏留白 + 「搜索」标题行，共用顶栏会让位（`Vertical/Header.tsx`）。
      nav_search: uiLayout === 'v3' ? <V4SearchPage /> : <SearchPage />,
      nav_songlist: <SongListPage />,
      // 样式三的两个入口（2026-10-30 用户要求）：首页 = 样式四 `HomePage`、榜单 = 样式四 `LeaderboardPage`。
      // 不是样式三原来那张「我的列表卡片页」，也不是在线歌单页 —— 那两页在 v3 已经不用了。
      nav_top: uiLayout === 'v3' ? <V4LeaderboardPage /> : <Leaderboard />,
      nav_love: uiLayout === 'v3' ? <V3HomePage /> : <Mylist />,
      nav_my_playlist: <OnlinePlaylist />,
      nav_onedrive: <OnlineDrive />,
      nav_xiaoai: <XiaoaiSpeakerPage />,
      nav_local_music: <LocalMusicPage />,
      nav_setting: <SettingPage />,
    }

    return visibleNavs.map((nav) => (
      <View collapsable={false} key={nav.id} style={styles.pageStyle}>
        {pageComponents[nav.id] ?? null}
      </View>
    ))
    // uiLayout 参与 nav_search 用哪套页面（v3 → 样式四搜索页），必须进依赖
  }, [visibleNavs, uiLayout])

  return (
    <View style={styles.container}>
      <PagerView
        ref={pagerViewRef}
        initialPage={activeIndexRef.current}
        // ⚠️ 保留全部页面：offscreenPageLimit=1 时，翻页超过 1 页距离（如 歌单→搜索→返回）
        // 的页面会被原生层回收重建，FlatList 滚动位置随之丢失（表现为返回瞬间跳回顶部）。
        // 各页 JS 侧本来就常驻内存，这里只是让原生视图也不回收，保证「歌单打开后的记忆」成立。
        offscreenPageLimit={Math.max(visibleNavs.length, 1)}
        onPageSelected={onPageSelected}
        onPageScrollStateChanged={onPageScrollStateChanged}
        scrollEnabled={
          !isFullscreenDetail &&
          !settingDetailTitle &&
          settingState.setting['common.homePageScroll'] &&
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
})

export default Main
