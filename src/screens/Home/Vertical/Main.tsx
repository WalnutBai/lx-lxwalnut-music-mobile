import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSettingDetailTitle, useHideHomeHeader } from '@/store/common/hook'
import { Dimensions, Keyboard, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, {
  Easing as REasing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import SearchPage from './SearchPage'
import HomePage from './HomePage'
import LeaderboardPage from './LeaderboardPage'

import Setting from '../Views/Setting'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { createStyle } from '@/utils/tools'
import { getLastDriveNavId, getLastOnlinePlaylistNavId, setNavActiveId } from '@/core/common'
import { navigations } from '@/navigation'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { closeToolPage, getToolPage } from '@/core/toolOverlay'
import { requestSettingDetailBack } from '@/core/common'
import {
  backToEntityNav,
  getBackDebugState,
  getLastEntityNavId,
  isHomeOnTop,
  isEntityNav,
  setVisibleNavIds,
  trackEntityNav,
  TOOL_NAV_IDS,
} from './v3BackNav'
import { openMv } from '@/core/mv'
import settingState from '@/store/setting/state'
import OnlinePlaylist from '../Views/OnlinePlaylist'
import { NAV_MENUS, SIDEBAR_NAV_IDS, type NAV_ID_Type } from '@/config/constant.ts'
import { useSettingValue } from '@/store/setting/hook.ts'

import OnlineDrive from '../Views/OnlineDrive'
import XiaoaiSpeaker from '../Views/XiaoaiSpeaker'
import LocalMusic from '../Views/LocalMusic'
import Header, { isOwnHeaderPage } from './Header'
import { useTheme } from '@/store/theme/hook'
import { drawerProbeTransition } from '@/utils/drawerPerfProbe'
import { orderNavMenus } from '../sidebarNav'
import {
  homePageTransitionProgress,
  notifyHomePageOpenInstant,
  notifyHomePageSettle,
} from './homePageTransition'

const hideKeys = ['list.isShowAlbumName'] as Readonly<Array<keyof LX.AppSetting>>


const ANIM_DURATION = 340

const ANIM_EASING = REasing.out(REasing.quad)


const SETTLE_THRESHOLD = 0.25

type NavTransition = { from: number; to: number; direction: 1 | -1 }

const isMenuVisible = (id: NAV_ID_Type, navStatus: Partial<Record<NAV_ID_Type, boolean>>) =>
  id !== 'nav_play_history' && (id === 'nav_setting' || (navStatus[id] ?? true))

const XiaoaiSpeakerPage = () => {
  const [visible, setVisible] = useState(commonState.navActiveId == 'nav_xiaoai')
  const component = useMemo(() => <XiaoaiSpeaker />, [])
  useEffect(() => {
    let currentId: CommonState['navActiveId'] = commonState.navActiveId
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      currentId = id
      
      if (id == 'nav_xiaoai') setVisible(true)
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
      
      if (id == 'nav_local_music') setVisible(true)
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
      
      if (id == 'nav_setting') setVisible(true)
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)

    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
    }
  }, [])
  return visible ? component : null
}

type PageRole = 'active' | 'outgoing' | 'incoming' | 'hidden'


const PUSH_RATIO = 0.3

const PageLayer = memo(
  ({
    navId,
    role,
    offset,
    progress,
    content,
  }: {
    navId: NAV_ID_Type
    role: PageRole
    
    offset: number
    
    progress: SharedValue<number>
    
    content: ReactNode
  }) => {
    
    const PUSH = offset * PUSH_RATIO
    const theme = useTheme()
    const animatedStyle = useAnimatedStyle(() => {
      const p = progress.value
      let x = offset
      if (role === 'outgoing') x = -PUSH * p
      else if (role === 'incoming') x = offset * (1 - p)
      else if (role === 'active') x = 0
      return { transform: [{ translateX: x }] }
    }, [role, offset, PUSH, progress])
    const hidden = role === 'hidden'
    const isMoving = role === 'incoming' || role === 'outgoing'

    return (
      <Animated.View
        collapsable={false}
        pointerEvents={role === 'active' ? 'auto' : 'none'}
        style={[
          styles.pageLayer,
          animatedStyle,
          {
            opacity: hidden ? 0 : 1,
            zIndex: role === 'incoming' ? 2 : 1,
            // Blocks the translucent page underneath while this one is moving.
            backgroundColor: isMoving ? theme['c-root-background'] : undefined,
          },
        ]}
      >
        {}
        {isOwnHeaderPage(navId) ? null : <Header navId={navId} />}
        <View collapsable={false} style={styles.pageBody}>
          {content}
        </View>
      </Animated.View>
    )
  }
)



const Main = () => {
  const settingDetailTitle = useSettingDetailTitle()
  const isFullscreenDetail = useHideHomeHeader()
  const { width: windowWidth } = useWindowDimensions()
  
  const pageOffset =
    Math.round(windowWidth) ||
    Math.round(Dimensions.get('window').width) ||
    Math.round(Dimensions.get('screen').width) ||
    360
  const screenWidth = pageOffset
  const navStatus = useSettingValue('common.navStatus')
  const splitLeaderboard = useSettingValue('common.splitLeaderboard')
  const homePageScroll = useSettingValue('common.homePageScroll')

  useEffect(() => {
    trackEntityNav(commonState.navActiveId)
  }, [commonState.navActiveId])

  
  useEffect(() => {
    setVisibleNavIds(visibleNavs.map((nav) => nav.id))
  }, [visibleNavs])

  useBackHandler(() => {
    const toolPage = getToolPage()
    if (__DEV__) {
      const state = getBackDebugState()
      console.log(
        `[Main.back] ── 入口 toolPage=${toolPage ?? 'null'} nav=${state.current} 是实体页=${isEntityNav(
          state.current
        )} lastEntity=${state.lastEntityNavId} settingDetailTitle=${JSON.stringify(
          commonState.settingDetailTitle
        )} settingDetailActive=${Boolean((global as any).lx.settingDetailActive)} visible=${state.visibleIds.join(
          '|'
        )} screens=[${state.screens}]`
      )
    }

    if (!isHomeOnTop()) {
      if (__DEV__) console.log('[Main.back] 👉 让位（栈顶不是首页）→ false')
      return false
    }

    if (toolPage) {
      
      if (toolPage === 'setting' && (settingDetailTitle || global.lx.settingDetailActive)) {
        if (__DEV__) console.log('[Main.back] 👉 分支1 设置子页退层（覆盖层内）→ true')
        requestSettingDetailBack()
        return true
      }
      if (__DEV__) console.log(`[Main.back] 👉 分支2 关闭工具页覆盖层 ${toolPage} → true`)
      closeToolPage()
      return true
    }

    
    if (!isEntityNav(commonState.navActiveId)) {
      if (__DEV__) console.log('[Main.back] 👉 分支3 nav 残留工具页 id，兜底回实体页 → true')
      backToEntityNav()
      return true
    }

    if (__DEV__) console.log('[Main.back] 👉 分支4 当前是实体页 → false（交给系统回桌面）')
    return false
  }, 'Main')

  const visibleNavs = useMemo(() => {
    const menus = SIDEBAR_NAV_IDS.filter((id) => {
      if (id === 'nav_plaza_songlist' && !splitLeaderboard) return false
      if (TOOL_NAV_IDS.includes(id)) return false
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
    if (idx == null && visibleNavs.length > 0) idx = 0
    return idx ?? 0
  }

  const menuOpenRef = useRef(false)
  const menuOpenBeforeToolRef = useRef(false)
  
  const reopenMenuRef = useRef(false)
  useEffect(() => {
    const handleMenuVisible = (visible: boolean) => {
      menuOpenRef.current = visible
    }
    global.app_event.on('changeMenuVisible', handleMenuVisible)
    return () => {
      global.app_event.off('changeMenuVisible', handleMenuVisible)
    }
  }, [])

  const [activeIndex, setActiveIndex] = useState(getInitialIndex)
  const activeIndexRef = useRef(activeIndex)
  const [transition, setTransition] = useState<NavTransition | null>(null)
  const transitionRef = useRef<NavTransition | null>(null)
  
  const progress = homePageTransitionProgress
  
  const dragProgressRef = useRef(0)
  const screenWidthRef = useRef(screenWidth)
  screenWidthRef.current = screenWidth

  
  const resolveNavId = useCallback(
    (selectedId: NAV_ID_Type): NAV_ID_Type => {
      const onlineNavIds: NAV_ID_Type[] = [
        'nav_love',
        'nav_my_playlist',
        'nav_tx_playlist',
        'nav_kg_playlist',
      ]
      const driveNavIds: NAV_ID_Type[] = ['nav_onedrive', 'nav_webdav']
      const isSamePageAsSelected = viewMap[commonState.navActiveId] === viewMap[selectedId]
      if (selectedId === 'nav_my_playlist') {
        return isSamePageAsSelected && onlineNavIds.includes(commonState.navActiveId)
          ? commonState.navActiveId
          : getLastOnlinePlaylistNavId()
      }
      if (selectedId === 'nav_onedrive') {
        return isSamePageAsSelected && driveNavIds.includes(commonState.navActiveId)
          ? commonState.navActiveId
          : getLastDriveNavId()
      }
      return selectedId
    },
    [viewMap]
  )

  const commit = useCallback(
    (index: number, settle = true) => {
      activeIndexRef.current = index
      transitionRef.current = null
      // Close the pager frame window; the drawer's own window is unaffected.
      drawerProbeTransition(false, { surface: 'pager', to: index })
      setActiveIndex(index)
      setTransition(null)
      
      
      if (settle) notifyHomePageSettle()
      if (reopenMenuRef.current) {
        reopenMenuRef.current = false
        
        notifyHomePageOpenInstant()
      }
      progress.setValue(0)
      global.lx.homePagerIdle = true
      
      const id = indexMap[index]
      if (!id) return
      const targetId = resolveNavId(id)
      if (targetId !== commonState.navActiveId) setNavActiveId(targetId)
    },
    [indexMap, progress, resolveNavId]
  )

  const goTo = useCallback(
    (index: number, animated = true) => {
      const from = activeIndexRef.current
      if (index == null) return
      
      if (index === from) {
        notifyHomePageSettle()
        return
      }
      Keyboard.dismiss()
      const fromId = indexMap[from]
      const toId = indexMap[index]
      const enteringTool = isEntityNav(fromId) && !isEntityNav(toId)
      const backToEntity = !isEntityNav(fromId) && isEntityNav(toId)
      if (enteringTool) menuOpenBeforeToolRef.current = menuOpenRef.current
      /*
        Open the pager frame window before `notifyHomePageSettle()`: that closes the drawer,
        which opens the drawer's own probe window, and the probe keeps a single window at a
        time -- so the pager's would be dropped and its frame data lost.
      */
      drawerProbeTransition(true, { surface: 'pager', from, to: index })
      notifyHomePageSettle()
      
      reopenMenuRef.current = backToEntity && menuOpenBeforeToolRef.current

      if (!animated) {
        commit(index)
        return
      }
      global.lx.homePagerIdle = false
      const next: NavTransition = { from, to: index, direction: 1 }
      transitionRef.current = next
      setTransition(next)
    },
    [commit, indexMap]
  )

  const commitRef = useRef(commit)
  commitRef.current = commit

  const goToRef = useRef(goTo)
  goToRef.current = goTo

  useEffect(() => {
    ;(global as any).__homeNavIntent = (id: NAV_ID_Type) => {
      const index = viewMap[id]
      if (index == null) return false
      if (activeIndexRef.current === index) {
        notifyHomePageSettle()
        return true
      }
      goToRef.current(index)
      return true
    }
    return () => {
      ;(global as any).__homeNavIntent = null
    }
  }, [viewMap])

  useEffect(() => {
    if (!transition) return
    progress.value = 0
    /*
      Reanimated `withTiming` instead of `Animated.timing().start()`: the shared value is
      written straight to the UI thread, so the animation starts without waiting for a
      bridge round-trip. That round-trip is what made the pager's first frame cost
      ~20ms while the drawer (already Reanimated) paid only ~15ms.
    */
    progress.value = withTiming(
      1,
      { duration: ANIM_DURATION, easing: ANIM_EASING },
      (finished) => {
        if (finished) {
          runOnJS(commitRef.current)(transition.to)
          return
        }
        if (__DEV__) {
          console.log('[ABC] ⚠ 位移动画被打断，强制回到静止态')
        }
        runOnJS(resetAfterAbortRef.current)()
      }
    )
    return () => {
      cancelAnimation(progress)
    }
    
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transition, progress])

  
  useEffect(() => {
    if (transition) return
    cancelAnimation(progress)
    progress.value = 0
  }, [transition, progress])

  
  const swipeEnabled =
    !!homePageScroll &&
    !isFullscreenDetail &&
    !settingDetailTitle &&
    commonState.navActiveId !== 'nav_play_history'
  const swipeEnabledRef = useRef(swipeEnabled)
  swipeEnabledRef.current = swipeEnabled

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => {
          if (!swipeEnabledRef.current) return false
          if (transitionRef.current) return false
          
          if (g.dx > -12) return false
          if (Math.abs(g.dx) <= Math.abs(g.dy) * 1.4) return false
          const from = activeIndexRef.current
          const to = from + 1
          if (to >= indexMap.length) return false
          const next: NavTransition = { from, to, direction: 1 }
          transitionRef.current = next
          dragProgressRef.current = 0
          Keyboard.dismiss()
          global.lx.homePagerIdle = false
          setTransition(next)
          return true
        },
        onPanResponderMove: (_e, g) => {
          const current = transitionRef.current
          if (!current) return
          const width = Math.max(1, screenWidthRef.current)
          const p = Math.min(1, Math.max(0, Math.abs(g.dx) / width))
          dragProgressRef.current = p
          progress.setValue(p)
        },
        onPanResponderRelease: (_e, g) => {
          const current = transitionRef.current
          if (!current) return
          const p = dragProgressRef.current
          const shouldComplete = p > SETTLE_THRESHOLD || Math.abs(g.vx) > 0.35
          Animated.timing(progress, {
            toValue: shouldComplete ? 1 : 0,
            duration: shouldComplete ? ANIM_DURATION * (1 - p) : ANIM_DURATION * p,
            easing: ANIM_EASING,
            
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (shouldComplete && finished) {
              commit(current.to)
              return
            }
            
            transitionRef.current = null
            setTransition(null)
            progress.setValue(0)
            global.lx.homePagerIdle = true
          })
        },
        onPanResponderTerminate: () => {
          const current = transitionRef.current
          if (!current) return
          Animated.timing(progress, {
            toValue: 0,
            duration: ANIM_DURATION,
            easing: ANIM_EASING,
            useNativeDriver: true,
          }).start(() => {
            transitionRef.current = null
            setTransition(null)
            
            progress.setValue(0)
            global.lx.homePagerIdle = true
          })
        },
      }),
    [indexMap.length, progress, commit]
  )

  
  useEffect(() => {
    const handleNavIdUpdate = (id: CommonState['navActiveId']) => {
      const index = viewMap[id]
      if (index == null) return
      if (activeIndexRef.current !== index) goTo(index)
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    return () => {
      global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
    }
  }, [viewMap, goTo])

  
  useEffect(() => {
    let index = viewMap[commonState.navActiveId]
    if (index == null && visibleNavs.length > 0) {
      index = 0
      if (visibleNavs[0]) setNavActiveId(visibleNavs[0].id)
    }
    if (index == null) return
    if (activeIndexRef.current !== index) goTo(index)
  }, [viewMap, visibleNavs, goTo])

  
  useEffect(() => {
    const handleConfigUpdated = (keys: Array<keyof LX.AppSetting>) => {
      if (!keys.includes('common.navStatus')) return
      const isActiveVisible = isMenuVisible(commonState.navActiveId, navStatus)
      if (!isActiveVisible && visibleNavs.length > 0) setNavActiveId(visibleNavs[0].id)
    }
    global.state_event.on('configUpdated', handleConfigUpdated)
    return () => {
      global.state_event.off('configUpdated', handleConfigUpdated)
    }
  }, [navStatus, visibleNavs])

  const pageComponents = useMemo(() => {
    const map: Partial<Record<NAV_ID_Type, ReactNode>> = {
      nav_search: <SearchPage />,
      
      nav_top: splitLeaderboard ? <LeaderboardPage fixedTab="boards" /> : <LeaderboardPage />,
      nav_plaza_songlist: <LeaderboardPage fixedTab="playlists" />,
      nav_love: (
        <HomePage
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
      nav_local_music: <LocalMusicPage />,
    }
    return map
  }, [splitLeaderboard])

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      {visibleNavs.map((nav, index) => {
        const role: PageRole = transition
          ? index === transition.from
            ? 'outgoing'
            : index === transition.to
              ? 'incoming'
              : 'hidden'
          : index === activeIndex
            ? 'active'
            : 'hidden'
        return (
          <PageLayer
            key={nav.id}
            navId={nav.id}
            role={role}
            offset={pageOffset}
            progress={progress}
            content={pageComponents[nav.id] ?? null}
          />
        )
      })}
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  
  pageLayer: {
    position: 'absolute' as const,
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  pageBody: {
    flex: 1,
  },
})

export default Main
