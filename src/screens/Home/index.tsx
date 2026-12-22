import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, StyleSheet, View } from 'react-native'
import { useHorizontalMode } from '@/utils/hooks'
import PageContent from '@/components/PageContent'
import PlayerBar from '@/components/player/PlayerBar'
import { setComponentId, setNavActiveId, exitApp, requestSettingDetailBack } from '@/core/common'
import { COMPONENT_IDS, PLAYER_BAR_SAFE_HEIGHT } from '@/config/constant'
import Horizontal from './Horizontal'
import Vertical from './Vertical'
import { navigations } from '@/navigation'
import ArtistSelectorManager from '@/components/ArtistSelectorManager'
import settingState from '@/store/setting/state'
import { useI18n } from '@/lang'

import { toast } from '@/utils/tools'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { useBackHandler } from '@/utils/hooks/useBackHandler.ts'
import { useSettingValue } from '@/store/setting/hook'
import { useHideHomeHeader } from '@/store/common/hook'
import { useHideBottomPlayer } from '@/hooks/useHideBottomPlayer'
import { PLAYER_BAR_HIDE_DURATION } from '@/hooks/useBottomPlayerSafePadding'
import { useMeasuredPlayerBarHeight } from '@/store/playerBarMetrics'
import { getMylistBackHandler } from '@/utils/mylistBackState'
import { consumeOnlinePlaylistBack } from '@/utils/onlinePlaylistBackState'
import { isDrawerOpen } from '@/utils/drawerOpenState'
import { setSearchText as setSearchState } from '@/core/search/search'
import WebLoginManager from '@/components/WebLoginManager.tsx'
import WyPhoneLoginManager from '@/components/WyPhoneLoginManager.tsx'
import WyRenewalManager from '@/components/WyRenewalManager.tsx'
import WyLoginChoiceManager from '@/components/WyLoginChoiceManager.tsx'
import QQLoginChoiceManager from '@/components/QQLoginChoiceManager.tsx'
import QQPhoneLoginManager from '@/components/QQPhoneLoginManager.tsx'
import QQWebLoginManager from '@/components/QQWebLoginManager.tsx'
import KgWebLoginManager from '@/components/KgWebLoginManager.tsx'
import XiaomiWebLoginManager from '@/components/XiaomiWebLoginManager.tsx'
import ContextSearchManager from '@/components/ContextSearchManager'
import VideoPlayerManager from '@/components/VideoPlayerManager.tsx'
import { isHomeOnTop } from './Vertical/v3BackNav'

import { closeToolPage, getToolPage } from '@/core/toolOverlay'
import {
  OrientationActiveProvider,
  WindowMetricsProvider,
  WindowScreenProvider,
  useOrientationMetrics,
} from '@/utils/windowMetrics'

interface Props {
  componentId: string
}

const ONLINE_PLAYLIST_GROUP: ReadonlyArray<CommonState['navActiveId']> = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

export default ({ componentId }: Props) => {
  const isHorizontalMode = useHorizontalMode()
  const isFullscreenDetail = useHideHomeHeader()
  const t = useI18n()
  const lastBackPressed = useRef(0)
  const previousHorizontalModeRef = useRef(isHorizontalMode)
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const hideBottomPlayer = useHideBottomPlayer()
  const measuredPlayerHeight = useMeasuredPlayerBarHeight()
  const floatingBottomMargin = useSettingValue('player.floatingPlayerBottomMargin') ?? 0
  const playerOutDistance =
    Math.max(measuredPlayerHeight, PLAYER_BAR_SAFE_HEIGHT) + Math.max(floatingBottomMargin, 0) + 12

  const playerHiddenAnim = useRef(new Animated.Value(hideBottomPlayer ? 1 : 0)).current

  const [playerAnimating, setPlayerAnimating] = useState(false)
  useEffect(() => {
    playerHiddenAnim.stopAnimation()
    setPlayerAnimating(true)
    const animation = hideBottomPlayer
      ? Animated.timing(playerHiddenAnim, {
          toValue: 1,
          duration: PLAYER_BAR_HIDE_DURATION,

          easing: Easing.bezier(0.55, 0.06, 1, 0.55),
          useNativeDriver: true,
        })
      : Animated.spring(playerHiddenAnim, {
          toValue: 0,

          damping: 17,
          stiffness: 180,
          mass: 0.85,
          overshootClamping: true,
          restDisplacementThreshold: 0.001,
          restSpeedThreshold: 0.001,
          useNativeDriver: true,
        })
    animation.start(({ finished }) => {
      if (finished) setPlayerAnimating(false)
    })
    return () => {
      animation.stop()
    }
  }, [hideBottomPlayer, playerHiddenAnim])
  /*
    useMemo is a fix, not an optimisation: a rebuilt array here rebuilds both
    interpolate nodes on every render, and `playerAnimating` toggles on every page
    transition. Native then throws `disconnectAnimatedNodeFromView ... does not exist`
    on each Choreographer batch, which surfaced as a full-screen RedBox that swallowed
    every tap.
  */
  const playerTransform = useMemo(
    () => [
      {
        translateY: playerHiddenAnim.interpolate({
          inputRange: [0, 1],
          outputRange: [0, playerOutDistance],
        }),
      },
      {
        scale: playerHiddenAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] }),
      },
    ],
    [playerHiddenAnim, playerOutDistance]
  )

  const {
    vertical: verticalMetrics,
    horizontal: horizontalMetrics,
    verticalScreen,
    horizontalScreen,
  } = useOrientationMetrics()
  const floatingPlayerBar = useMemo(
    () =>
      isFixedBottomPlayer ? null : (
        <Animated.View
          pointerEvents="box-none"
          renderToHardwareTextureAndroid={playerAnimating}
          style={[styles.floatingPlayerSlot, { transform: playerTransform }]}
        >
          <PlayerBar componentId={componentId} isHome />
        </Animated.View>
      ),
    [isFixedBottomPlayer, componentId, playerAnimating, playerTransform]
  )
  const fixedPlayerBar = useMemo(
    () =>
      isFixedBottomPlayer && !hideBottomPlayer ? (
        <PlayerBar componentId={componentId} isHome />
      ) : null,
    [isFixedBottomPlayer, hideBottomPlayer, componentId]
  )
  const dynamicBgApplied = isDynamicBg && dynamicBgGlobal

  useEffect(() => {
    if (previousHorizontalModeRef.current === isHorizontalMode) return
    previousHorizontalModeRef.current = isHorizontalMode
  }, [isHorizontalMode])

  useEffect(() => {
    setComponentId(COMPONENT_IDS.home, componentId)

    if (settingState.setting['player.startupPushPlayDetailScreen']) {
      navigations.pushPlayDetailScreen(componentId, true)
    }
    const handleGlobalSearch = (text: string) => {
      setSearchState(text)
      setNavActiveId('nav_search')
    }

    global.app_event.on('triggerSearch', handleGlobalSearch)

    return () => {
      global.app_event.off('triggerSearch', handleGlobalSearch)
    }
  }, [componentId])

  useBackHandler(
    useCallback(() => {
      const nav = commonState.navActiveId
      const online = ONLINE_PLAYLIST_GROUP.includes(nav)
      const mylistBack = getMylistBackHandler()
      const settingDetail = Boolean(commonState.settingDetailTitle || global.lx.settingDetailActive)
      const log = (msg: string) => {
        if (__DEV__) console.log(`[Home.back] ${msg}`)
      }

      if (__DEV__) {
        console.log(
          `[Home.back] ── 入口 nav=${nav} 栈顶OK=${isHomeOnTop()} 栈=[${commonState.componentIds
            .map((c) => `${c.name}:${c.id}`)
            .join(',')}] settingDetailTitle=${JSON.stringify(
            commonState.settingDetailTitle
          )} settingDetailActive=${Boolean(
            (global as any).lx.settingDetailActive
          )} 在线歌单组=${online} mylistBack=${Boolean(mylistBack)} 距上次返回=${
            lastBackPressed.current ? `${Date.now() - lastBackPressed.current}ms` : '无'
          }`
        )
      }

      if (!isHomeOnTop()) {
        log('让位（栈顶不是首页）→ 返回 false')
        return false
      }

      const toolPage = getToolPage()
      if (toolPage) {
        if (toolPage === 'setting' && settingDetail) {
          log('分支0 设置子页退层（覆盖层内）→ 返回 true')
          requestSettingDetailBack()
          return true
        }
        log(`分支0 关闭工具页覆盖层 ${toolPage} → 返回 true`)
        closeToolPage()
        return true
      }

      if (isDrawerOpen()) {
        log('分支-1 侧栏展开中 → 关闭侧栏 → 返回 true')
        global.app_event.changeMenuVisible(false)
        return true
      }

      if (online && consumeOnlinePlaylistBack()) {
        log('分支1 在线歌单退层 → 返回 true')
        return true
      }

      if (nav === 'nav_setting' && settingDetail) {
        log('分支2 设置子页退层（pager 内）→ 返回 true')
        requestSettingDetailBack()
        return true
      }

      if (mylistBack && nav === 'nav_love') {
        log('分支3 我的列表退层 → 返回 true')
        mylistBack()
        return true
      }

      if (nav === 'nav_setting') {
        log('分支4 设置页（无子页）→ 返回 false（交给系统）')
        return false
      }

      if (nav === 'nav_play_history') {
        log('分支5 播放历史退层 → 返回 true')
        setNavActiveId(commonState.lastNavActiveId)
        return true
      }

      const now = Date.now()
      if (lastBackPressed.current && now - lastBackPressed.current < 2000) {
        log('分支6 双击退出 App')
        exitApp('System Back Double Press')
        return true
      }

      lastBackPressed.current = now
      log('分支7 首次按返回 → 提示"再按一次退出" → 返回 true')
      toast(t('exit_app_tip_double_press'))
      return true
    }, [t]),
    'Home'
  )

  return (
    <>
      <PageContent allowDynamicBackground={dynamicBgApplied}>
        <View style={styles.root}>
          <WindowMetricsProvider value={verticalMetrics}>
            <WindowScreenProvider value={verticalScreen}>
              <OrientationActiveProvider value={!isHorizontalMode}>
                <View
                pointerEvents={isHorizontalMode ? 'none' : 'auto'}
                style={[
                  styles.orientationLayer,
                  {
                    width: verticalScreen.width,
                    height: verticalScreen.height,
                    opacity: isHorizontalMode ? 0 : 1,
                    zIndex: isHorizontalMode ? 0 : 1,
                  },
                ]}
              >
                <Vertical
                  componentId={componentId}
                  floatingPlayerSlot={floatingPlayerBar}
                  fixedPlayerSlot={fixedPlayerBar}
                />
                </View>
              </OrientationActiveProvider>
            </WindowScreenProvider>
          </WindowMetricsProvider>
          <WindowMetricsProvider value={horizontalMetrics}>
            <WindowScreenProvider value={horizontalScreen}>
              <OrientationActiveProvider value={isHorizontalMode}>
                <View
                pointerEvents={isHorizontalMode ? 'auto' : 'none'}
                style={[
                  styles.orientationLayer,
                  {
                    width: horizontalScreen.width,
                    height: horizontalScreen.height,
                    opacity: isHorizontalMode ? 1 : 0,
                    zIndex: isHorizontalMode ? 1 : 0,
                  },
                ]}
              >
                <Horizontal componentId={componentId} />
                {floatingPlayerBar}
                </View>
              </OrientationActiveProvider>
            </WindowScreenProvider>
          </WindowMetricsProvider>
        </View>
      </PageContent>
      <ArtistSelectorManager />
      <WyLoginChoiceManager />
      <WyPhoneLoginManager />
      <WyRenewalManager />
      <WebLoginManager />
      <QQLoginChoiceManager />
      <QQPhoneLoginManager />
      <QQWebLoginManager />
      <KgWebLoginManager />
      <XiaomiWebLoginManager />
      <VideoPlayerManager />
      <ContextSearchManager />
    </>
  )
}

const styles = {
  root: {
    flex: 1,
    position: 'relative' as const,
  },

  orientationLayer: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    overflow: 'hidden' as const,
  },

  floatingPlayerSlot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
  },
}
