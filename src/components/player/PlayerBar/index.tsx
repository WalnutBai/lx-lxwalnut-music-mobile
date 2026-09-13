import { memo, useCallback, useEffect, useMemo, useRef } from 'react'
import { PanResponder, Platform, View, TouchableOpacity } from 'react-native'
import { useKeyboard } from '@/utils/hooks'
import Pic from './components/Pic'
import Title from './components/Title'
import PlayInfo from './components/PlayInfo'
import ControlBtn from './components/ControlBtn'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { Icon } from '@/components/common/Icon'
import { navigations } from '@/navigation'
import { usePlayerMusicInfo } from '@/store/player/hook'
import PlayerPlaylist, { PlayerPlaylistType } from '@/components/player/PlayerPlaylist.tsx'
import MiniProgressBar from '@/components/player/PlayerBar/components/MiniProgressBar.tsx'
import playerState from '@/store/player/state'
import { COMPONENT_IDS, LIST_IDS } from '@/config/constant'
import commonState from '@/store/common/state'
import LiquidGlass from '@/components/liquid-glass'

export default memo(
  ({
    componentId,
    isHome = false,
    sourceNativeId = '',
  }: {
    componentId: string
    isHome?: boolean
    /** React native tag of the backdrop container to sample for the glass. */
    sourceNativeId?: string
  }) => {
    const { keyboardShown } = useKeyboard()
    const theme = useTheme()
    const musicInfo = usePlayerMusicInfo()
    const longPressedRef = useRef(false)
    const playlistRef = useRef<PlayerPlaylistType>(null)
    const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
    const picOpacity = useSettingValue('theme.picOpacity')
    const bottomPlayerBgOpacity = useSettingValue('theme.bottomPlayerBgOpacity')
    const bottomPlayerBgRadius = useSettingValue('theme.bottomPlayerBgRadius')
    const isSwipeToShowPlaylist = useSettingValue('player.isSwipeToShowPlaylist')
    const isOldPlayerStyle = useSettingValue('player.isOldPlayerStyle')
    const isCoverCircular = useSettingValue('player.isCoverCircular')

    // 圆角开大后，封面/文字会贴近圆弧，超过阈值就让左侧内容与进度条向内让出一点空间
    // 三个控制按钮（上一首/播放暂停/下一首、列表按钮）保持原位不动
    const contentInset = useMemo(() => {
      const radius = bottomPlayerBgRadius ?? 16
      const START_RADIUS = 20 // 圆角超过该值才开始偏移
      if (radius <= START_RADIUS) return 0
      return Math.round((radius - START_RADIUS) * 0.5)
    }, [bottomPlayerBgRadius])

    const handleLongPress = useCallback(() => {
      longPressedRef.current = true
      const listId = playerState.playMusicInfo.listId
      if (!listId || listId == LIST_IDS.DOWNLOAD) return
      global.app_event.jumpListPosition()
    }, [])

    const handleNavigate = useCallback(() => {
      if (longPressedRef.current) {
        longPressedRef.current = false
        return
      }
      if (!musicInfo.id) return
      navigations.pushPlayDetailScreen(componentId)
    }, [componentId, musicInfo.id])

    const handleShowPlaylist = () => {
      if (commonState.componentIds.some((item) => item.name === COMPONENT_IDS.playDetail)) return
      playlistRef.current?.show()
    }

    useEffect(() => {
      global.app_event.on('showPlaylist', handleShowPlaylist)
      return () => {
        global.app_event.off('showPlaylist', handleShowPlaylist)
      }
    }, [])

    const gestureAction = useRef<'drawer' | 'playlist' | null>(null)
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
          } else if (isSwipeToShowPlaylist && Math.abs(dy) > Math.abs(dx) * 1.5) {
            if (dy < -10) {
              gestureAction.current = 'playlist'
              return true
            }
          }
          return false
        },
        onPanResponderRelease: (evt, gestureState) => {
          const { dx, dy } = gestureState
          if (gestureAction.current === 'drawer') {
            if (drawerLayoutPosition === 'left' && dx > 50) {
              global.app_event.changeMenuVisible(true)
            } else if (drawerLayoutPosition === 'right' && dx < -50) {
              global.app_event.changeMenuVisible(true)
            }
          } else if (gestureAction.current === 'playlist' && dy < -50) {
            handleShowPlaylist()
          }
          gestureAction.current = null
        },
        onPanResponderTerminate: (evt, gestureState) => {
          gestureAction.current = null
        },
      })
    ).current

    const playerComponent = useMemo(() => {
      // 跟随主题内容背景色（深色主题下为深色），保留用户可调的透明度
      const contentBg = (theme['c-content-background'] as string) || 'rgb(255, 255, 255)'
      const m = contentBg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
      const bgRgb = m ? `${m[1]}, ${m[2]}, ${m[3]}` : '255, 255, 255'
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
              <TouchableOpacity style={styles.menuBtn} onPress={handleShowPlaylist}>
                <Icon name="menu" color={theme['c-button-font']} size={22} />
              </TouchableOpacity>
            )}
          </View>
        </>
      )

      // Liquid glass: enabled on Android 13 (API 33)+. The engine samples the
      // whole RN root tree as its backdrop (see GlassViewManager). A
      // self-recursion guard + host-size record patch in the vendored engine
      // (android/liquidglass/.../LiquidGlassimpl.java) prevents the hwui
      // stack overflow that happened when the glass (in the tree) re-entered
      // its own draw during backdrop recording. Below API 33 the engine
      // no-ops and the bar keeps its classic translucent background.
      // NOTE: Platform.Version is the Android *major* version (e.g. "13"),
      // not the API level. Android 13 == API 33.
      const useGlass =
        Platform.OS === 'android' && parseInt(Platform.Version, 10) >= 13 && !isOldPlayerStyle

      return (
        <View style={styles.wrapper}>
          <View
            style={[
              isOldPlayerStyle ? styles.oldContainer : styles.container,
              {
                backgroundColor: useGlass
                  ? `rgba(${bgRgb}, ${Math.max(8, bottomPlayerBgOpacity - 25) / 100})`
                  : `rgba(${bgRgb}, ${bottomPlayerBgOpacity / 100})`,
                borderRadius: bottomPlayerBgRadius ?? 16,
              },
            ]}
            {...panResponder.panHandlers}
          >
            {useGlass && (
              <LiquidGlass
                style={styles.glass}
                sourceNativeId={sourceNativeId}
                cornerRadiusDp={Math.min(bottomPlayerBgRadius ?? 16, 32)}
                refractionHeightDp={14}
                refractionOffsetDp={40}
                blurRadius={6}
                dispersion={0.6}
                tintAlpha={0.15}
                tintColor="rgba(255,255,255,1)"
                touchEffectEnabled={false}
              />
            )}
            {isOldPlayerStyle ? (
              <View style={styles.oldTopRow}>{content}</View>
            ) : (
              <>
                {isCoverCircular ? null : <MiniProgressBar inset={contentInset} />}
                <View style={styles.contentWrap}>{content}</View>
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
      sourceNativeId,
    ])

    return (
      <>
        {keyboardShown ? null : playerComponent}
        <PlayerPlaylist ref={playlistRef} />
      </>
    )
  }
)

const styles = createStyle({
  wrapper: {
    paddingHorizontal: 10,
    paddingBottom: 12,
    paddingTop: 4,
  },
  container: {
    width: '100%',
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 12,
    // 圆角由 theme.bottomPlayerBgRadius 设置项以内联样式注入，此处不再硬编码四角
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
    shadowColor: 'rgba(0, 0, 0, 0.15)',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    overflow: 'hidden',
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
    // justifyContent: 'space-evenly',
    // height: 48,
    // backgroundColor: 'rgba(0, 0, 0, .1)',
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
  // row: {
  //   flexDirection: 'row',
  //   flexGrow: 0,
  //   flexShrink: 0,
  // },
  oldContainer: {
    width: '100%',
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 12,
    // 圆角由 theme.bottomPlayerBgRadius 设置项以内联样式注入，此处不再硬编码四角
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
  // Absolute backdrop layer that sits *behind* the bar content. The native
  // LiquidGlassView fills the parent and refracts the view tagged via
  // sourceNativeId.
  glass: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  // Wraps the row content so it draws *on top of* the glass overlay.
  contentWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexGrow: 1,
  },
})
