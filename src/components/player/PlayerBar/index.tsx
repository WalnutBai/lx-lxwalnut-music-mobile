import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dimensions, PanResponder, View, TouchableOpacity, LayoutChangeEvent } from 'react-native'
import { useKeyboard, useWindowSize } from '@/utils/hooks'
import Pic from './components/Pic'
import Title from './components/Title'
import PlayInfo from './components/PlayInfo'
import ControlBtn from './components/ControlBtn'
import { createStyle } from '@/utils/tools'
import { parseColor, toCssRgba } from '@/utils/color'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { Icon } from '@/components/common/Icon'
import { navigations } from '@/navigation'
import { getIconSize, getPlayerBarScale, getPageScale } from '@/utils/pixelRatio'
import { usePlayerMusicInfo } from '@/store/player/hook'
import PlayerPlaylist, { PlayerPlaylistType } from '@/components/player/PlayerPlaylist.tsx'
import MiniProgressBar from '@/components/player/PlayerBar/components/MiniProgressBar.tsx'
import playerState from '@/store/player/state'
import { COMPONENT_IDS, LIST_IDS } from '@/config/constant'
import commonState from '@/store/common/state'
import { getCutoutLeftPx } from '@/utils/nativeModules/utils'
import { PlayerBarHeightProvider } from '@/context/PlayerBarHeightContext'
import { setMeasuredPlayerBarHeight } from '@/store/playerBarMetrics'
import { useBottomNavHeight } from '@/context/BottomNavHeightContext'
import useBottomInset from '@/hooks/useBottomInset'
import LiquidGlass, { isLiquidGlassSupported } from './LiquidGlass'
import { logLocateInfo } from '@/core/listLocateLog'
import { oscLog } from '@/utils/debugOscillation'
const NAV_WIDTH = 68

const PLAYER_BOTTOM_GAP = 1

const FIXED_PLAYER_BOTTOM_GAP = 12

const useLandscapeSidebarInset = (
  enabled: boolean,
  isLandscapeStretch: boolean,
  navWidth: number
) => {
  const [cutoutLeft, setCutoutLeft] = useState(() => {
    const screen = Dimensions.get('screen')
    const window = Dimensions.get('window')
    return Math.max(0, screen.width - window.width)
  })

  useEffect(() => {
    if (!enabled || isLandscapeStretch) return
    const update = () => {
      void getCutoutLeftPx().then((px) => {
        const { PixelRatio } = require('react-native')
        setCutoutLeft(px > 0 ? Math.round(px / PixelRatio.get()) : 0)
      })
    }
    update()
    const subscription = Dimensions.addEventListener('change', update)
    return () => subscription.remove()
  }, [enabled, isLandscapeStretch])

  return enabled ? navWidth + (isLandscapeStretch ? 0 : cutoutLeft) : 0
}

export default memo(
  ({
    componentId,
    isHome = false,
    landscapeSidebarHidden = false,
    insideContentColumn = false,
  }: {
    componentId: string
    isHome?: boolean
    landscapeSidebarHidden?: boolean
    insideContentColumn?: boolean
  }) => {
    const { keyboardShown } = useKeyboard()
    const { width: windowWidth, height: windowHeight } = useWindowSize()
    const barScale = getPlayerBarScale(windowWidth)
    const rb = (v: number) => Math.round(v * barScale)
    const ri = (v: number) => Math.round(getIconSize(v) * barScale)
    const isLandscapeHome = isHome && windowWidth > windowHeight
    const isLandscapeStretch = useSettingValue('theme.isLandscapeStretch')
    const scaledNavWidth =
      getPageScale(windowWidth) > 1 ? Math.round(NAV_WIDTH * getPageScale(windowWidth)) : NAV_WIDTH
    const rawLandscapeSidebarInset = useLandscapeSidebarInset(
      isLandscapeHome,
      isLandscapeStretch,
      scaledNavWidth
    )
    const landscapeSidebarInset =
      isLandscapeHome && landscapeSidebarHidden
        ? Math.max(0, rawLandscapeSidebarInset - scaledNavWidth)
        : rawLandscapeSidebarInset
    const bottomInset = useBottomInset()
    const bottomNavInset = useBottomNavHeight()
    const theme = useTheme()
    const musicInfo = usePlayerMusicInfo()
    const longPressedRef = useRef(false)
    const [measuredHeight, setMeasuredHeight] = useState(0)
    const playlistRef = useRef<PlayerPlaylistType>(null)
    const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
    const bottomPlayerBgOpacity = useSettingValue('theme.bottomPlayerBgOpacity')
    const bottomPlayerBgRadius = useSettingValue('theme.bottomPlayerBgRadius')
    const isOldPlayerStyle = useSettingValue('player.isOldPlayerStyle')
    const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
    const isCoverCircular = useSettingValue('player.isCoverCircular')
    const floatingPlayerLeftMargin = useSettingValue('player.floatingPlayerLeftMargin') ?? 0
    const floatingPlayerBottomMargin = useSettingValue('player.floatingPlayerBottomMargin') ?? 0
    const liquidGlassEnabled = useSettingValue('player.liquidGlassEnabled')
    const glassActive =
      liquidGlassEnabled === true && isLiquidGlassSupported() && isHome && !insideContentColumn
    const contentInset = useMemo(() => {
      const radius = bottomPlayerBgRadius ?? 16
      const START_RADIUS = 20
      if (radius <= START_RADIUS) return 0
      return Math.round((radius - START_RADIUS) * 0.5)
    }, [bottomPlayerBgRadius])

    useEffect(() => {
      oscLog('player-bar-x', {
        windowW: Math.round(windowWidth),
        windowH: Math.round(windowHeight),
        isLandscapeHome,
        isLandscapeStretch,
        scaledNavWidth,
        rawLandscapeSidebarInset,
        landscapeSidebarInset,
        landscapeSidebarHidden,
        contentInset,
        floatingPlayerLeftMargin,
        bottomInset,
        bottomNavInset,
        isFixedBottomPlayer,
        insideContentColumn,
      })
    }, [
      windowWidth,
      windowHeight,
      isLandscapeHome,
      isLandscapeStretch,
      scaledNavWidth,
      rawLandscapeSidebarInset,
      landscapeSidebarInset,
      landscapeSidebarHidden,
      contentInset,
      floatingPlayerLeftMargin,
      bottomInset,
      bottomNavInset,
      isFixedBottomPlayer,
      insideContentColumn,
    ])

    const handleLongPress = useCallback(() => {
      longPressedRef.current = true
      const listId = playerState.playMusicInfo.listId
      if (!listId || listId == LIST_IDS.DOWNLOAD) {
        logLocateInfo(
          `播放器长按被忽略 listId=${listId ?? '<空>'}（无列表或下载列表不支持定位）`
        )
        return
      }
      global.app_event.jumpListPosition()
    }, [])

    const handleNavigate = useCallback(() => {
      if (longPressedRef.current) {
        longPressedRef.current = false
        return
      }
      if (!musicInfo.id) {
        return
      }
      navigations.pushPlayDetailScreen(componentId)
    }, [componentId, musicInfo.id])

    const handleShowPlaylist = () => {
      const ids = commonState.componentIds
      if (ids[ids.length - 1]?.name === COMPONENT_IDS.playDetail) return
      playlistRef.current?.show()
    }

    useEffect(() => {
      global.app_event.on('showPlaylist', handleShowPlaylist)
      return () => {
        global.app_event.off('showPlaylist', handleShowPlaylist)
      }
    }, [])

    const gestureAction = useRef<'drawer' | null>(null)
    const panResponder = useRef(
      PanResponder.create({
        onMoveShouldSetPanResponder: (evt, gestureState) => {
          const { dx, dy } = gestureState
          if (Math.abs(dx) > Math.abs(dy) * 1.5) {
            if (drawerLayoutPosition === 'left' && dx > 10) {
              gestureAction.current = 'drawer'
              return true
            }
            if (drawerLayoutPosition === 'right' && dx < -10) {
              gestureAction.current = 'drawer'
              return true
            }
          }
          return false
        },
        onPanResponderRelease: (evt, gestureState) => {
          const { dx } = gestureState
          if (gestureAction.current === 'drawer') {
            if (drawerLayoutPosition === 'left' && dx > 50) {
              global.app_event.changeMenuVisible(true)
            } else if (drawerLayoutPosition === 'right' && dx < -50) {
              global.app_event.changeMenuVisible(true)
            }
          }
          gestureAction.current = null
        },
        onPanResponderTerminate: (evt, gestureState) => {
          gestureAction.current = null
        },
      })
    ).current

    const playerComponent = useMemo(() => {
      /*
        2026-11-10 修「暗色下底栏惨白」：
        主题没配 `c-music-bar` 时，原来拿 `c-content-background` 当兜底 ——
        它的兜底值是 `c-primary-light-1000`（浅色变量），暗色主题下就变成一条白条。
        现在兜底改成 `c-page-base`：它是主题按**当前亮/暗**算好的不透明页面底，
        所以底栏永远跟着主题走（浅色主题浅、暗色主题深）。
      */
      const contentBg =
        (theme['c-page-base'] as string) || (theme['c-content-background'] as string) || 'rgb(0,0,0)'
      const m = contentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
      const bgRgb = m ? `${m[1]}, ${m[2]}, ${m[3]}` : '0, 0, 0'
      const content = (
        <>
          <TouchableOpacity
            style={[styles.left, { marginLeft: contentInset }]}
            onPress={handleNavigate}
            onLongPress={handleLongPress}
            activeOpacity={0.8}
          >
            <Pic />
            <View style={styles.center}>
              <Title />
              <PlayInfo isHome={isHome} />
            </View>
          </TouchableOpacity>
          <View style={styles.right}>
            <ControlBtn />
            {isOldPlayerStyle ? null : (
              <TouchableOpacity
                style={[styles.menuBtn, { width: rb(46), height: rb(46) }]}
                onPress={handleShowPlaylist}
              >
                <Icon
                  name="menu"
                  color={theme['c-music-bar-font'] || theme['c-button-font']}
                  rawSize={ri(22)}
                />
              </TouchableOpacity>
            )}
          </View>
        </>
      )

      const sideGap = rb(10)
      const leftGap = isFixedBottomPlayer
        ? (insideContentColumn ? 0 : landscapeSidebarInset) + sideGap
        : landscapeSidebarInset + floatingPlayerLeftMargin + sideGap
      const bottomGap = isFixedBottomPlayer
        ? FIXED_PLAYER_BOTTOM_GAP
        : floatingPlayerBottomMargin + bottomNavInset + PLAYER_BOTTOM_GAP + bottomInset
      const glassMargin = Math.min(leftGap, sideGap, bottomGap)

      return (
        <View
          pointerEvents={isFixedBottomPlayer ? 'auto' : 'box-none'}
          onLayout={handlePlayerBarLayout}
          style={[
            isFixedBottomPlayer ? styles.fixedPlayerWrapper : styles.floatingPlayerHost,
            isFixedBottomPlayer
              ? {
                  marginLeft: insideContentColumn ? 0 : landscapeSidebarInset,
                  paddingBottom: FIXED_PLAYER_BOTTOM_GAP,
                  paddingHorizontal: rb(10),
                  paddingTop: rb(4),
                }
              : {
                  left: landscapeSidebarInset + floatingPlayerLeftMargin,
                  bottom: floatingPlayerBottomMargin + bottomNavInset,
                  paddingBottom: PLAYER_BOTTOM_GAP + bottomInset,
                  paddingHorizontal: rb(10),
                  paddingTop: rb(4),
                },
          ]}
        >
          <View
            style={[
              isOldPlayerStyle ? styles.oldCapsule : styles.capsule,
              {
                overflow: glassActive ? 'visible' : 'hidden',
                backgroundColor: glassActive
                  ? 'transparent'
                  : theme['c-music-bar']
                    ? toCssRgba(
                        parseColor(theme['c-music-bar'] as string),
                        bottomPlayerBgOpacity / 100
                      )
                    : `rgba(${bgRgb}, ${bottomPlayerBgOpacity / 100})`,
                borderRadius: bottomPlayerBgRadius ?? 16,
                paddingVertical: rb(10),
                paddingLeft: rb(12),
                paddingRight: rb(12),
              },
            ]}
            {...panResponder.panHandlers}
          >
            {glassActive ? (
              <LiquidGlass enabled radius={bottomPlayerBgRadius ?? 16} margin={glassMargin} />
            ) : null}
            {isOldPlayerStyle ? (
              <View style={styles.oldTopRow}>{content}</View>
            ) : (
              <>
                {isCoverCircular ? null : <MiniProgressBar inset={contentInset} />}
                {content}
              </>
            )}
          </View>
        </View>
      )
    }, [
      theme,
      isHome,
      handleNavigate,
      handleLongPress,
      handleShowPlaylist,
      panResponder.panHandlers,
      drawerLayoutPosition,
      bottomPlayerBgOpacity,
      bottomPlayerBgRadius,
      contentInset,
      isOldPlayerStyle,
      isCoverCircular,
      isFixedBottomPlayer,
      insideContentColumn,
      landscapeSidebarInset,
      bottomInset,
      bottomNavInset,
      floatingPlayerLeftMargin,
      floatingPlayerBottomMargin,
      barScale,
      glassActive,
    ])

    const handlePlayerBarLayout = useCallback(
      (e: LayoutChangeEvent) => {
        const { height, width, x, y } = e.nativeEvent.layout
        oscLog('player-bar-layout', {
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
        })
        setMeasuredHeight(height)
        setMeasuredPlayerBarHeight(isFixedBottomPlayer ? 0 : height)
      },
      [isFixedBottomPlayer]
    )

    return (
      <PlayerBarHeightProvider value={isFixedBottomPlayer ? 0 : measuredHeight}>
        {keyboardShown ? null : playerComponent}
        <PlayerPlaylist ref={playlistRef} />
      </PlayerBarHeightProvider>
    )
  }
)

const styles = createStyle({
  floatingPlayerHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 10,
    paddingTop: 4,
    zIndex: 50,
  },
  fixedPlayerWrapper: {
    paddingHorizontal: 10,
    paddingTop: 4,
  },
  capsule: {
    width: '100%',
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
    shadowColor: 'rgba(0, 0, 0, 0.15)',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    overflow: 'hidden',
  },
  gradientBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  left: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  center: {
    flexDirection: 'column',
    flexGrow: 1,
    flexShrink: 1,
    paddingLeft: 5,
    height: '100%',
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    flexGrow: 0,
    flexShrink: 0,
    paddingLeft: 5,
    paddingRight: 5,
  },
  menuBtn: {
    width: 46,
    height: 46,
    justifyContent: 'center',
    alignItems: 'center',
  },
  oldCapsule: {
    width: '100%',
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 12,
    flexDirection: 'column',
    alignItems: 'stretch',
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
    shadowColor: 'rgba(0, 0, 0, 0.15)',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    overflow: 'hidden',
  },
  oldTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
})
