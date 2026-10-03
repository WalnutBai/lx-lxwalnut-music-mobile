import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dimensions, PanResponder, View, TouchableOpacity, LayoutChangeEvent } from 'react-native'
import { useKeyboard, useWindowSize } from '@/utils/hooks'
import Pic from './components/Pic'
import Title from './components/Title'
import PlayInfo from './components/PlayInfo'
import ControlBtn from './components/ControlBtn'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { Icon } from '@/components/common/Icon'
import { navigations } from '@/navigation'
import { getIconSize, getPlayerBarScale, getPageScaleSoft, getPageScale } from '@/utils/pixelRatio'
import { usePlayerMusicInfo } from '@/store/player/hook'
import PlayerPlaylist, { PlayerPlaylistType } from '@/components/player/PlayerPlaylist.tsx'
import MiniProgressBar from '@/components/player/PlayerBar/components/MiniProgressBar.tsx'
import playerState from '@/store/player/state'
import { COMPONENT_IDS, LIST_IDS } from '@/config/constant'
import commonState from '@/store/common/state'
import { getCutoutLeftPx } from '@/utils/nativeModules/utils'
import { PlayerBarHeightProvider } from '@/context/PlayerBarHeightContext'
import { useBottomNavHeight } from '@/context/BottomNavHeightContext'
import useBottomInset from '@/hooks/useBottomInset'
import LiquidGlass, { isLiquidGlassSupported } from './LiquidGlass'
const NAV_WIDTH = 68

const PLAYER_BOTTOM_GAP = 1

// 旧版固定布局的底部间隙（9/15 悬浮化重构前的原值）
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
    /** 横屏侧栏是否已经让开（首页的整屏覆盖子页面，如歌单详情）。为真时播放器不再为侧栏留位。 */
    landscapeSidebarHidden?: boolean
    /**
     * 固定样式 + 横屏时，播放器渲染在横屏布局「侧栏右侧的内容列」内（恢复 8-17 旧版挂载点）。
     * 此时侧栏在播放器左侧独立占满全高，播放器不需要再做任何侧栏留白。
     */
    insideContentColumn?: boolean
  }) => {
    const { keyboardShown } = useKeyboard()
    const { width: windowWidth, height: windowHeight } = useWindowSize()
    // 底栏二次阻尼缩放（见 getPlayerBarScale）：车机 ≈1.22，手机恒为 1 逐像素不变。
    // rb=固定 dp 值；ri=图标（getIconSize 1.3 封顶 × 系数，rawSize 跳过内部 scaleSizeW）
    const barScale = getPlayerBarScale(windowWidth)
    const rb = (v: number) => Math.round(v * barScale)
    const ri = (v: number) => Math.round(getIconSize(v) * barScale)
    const isLandscapeHome = isHome && windowWidth > windowHeight
    const isLandscapeStretch = useSettingValue('theme.isLandscapeStretch')
    // 侧栏让位宽度必须与 Aside 的实际渲染宽度同曲线：Aside 大屏下 width = 68×页系数
    // （见 Aside 的 useAsideScale），本组件若用别的曲线，悬浮播放器会横向压到侧栏上
    // （09-29 截图冲突）。仅大屏（页系数>1）启用缩放值，手机保持裸 68 逐像素不变。
    const scaledNavWidth =
      getPageScale(windowWidth) > 1 ? Math.round(NAV_WIDTH * getPageScale(windowWidth)) : NAV_WIDTH
    const rawLandscapeSidebarInset = useLandscapeSidebarInset(
      isLandscapeHome,
      isLandscapeStretch,
      scaledNavWidth
    )
    // 侧栏让开时把侧栏宽度从留白里扣掉，否则播放器会整块右移、左边空出一条
    // 给一个已经不存在的侧栏。挖孔避让（cutoutLeft）保留，所以用 Math.max 兜住不减成负数。
    const landscapeSidebarInset =
      isLandscapeHome && landscapeSidebarHidden
        ? Math.max(0, rawLandscapeSidebarInset - scaledNavWidth)
        : rawLandscapeSidebarInset
    const bottomInset = useBottomInset()
    // 样式四底栏高度（非样式四布局恒为 0）：悬浮播放栏的 bottom 需要抬高底栏高度，
    // 否则会盖在底栏上（2026-10-03）
    const bottomNavInset = useBottomNavHeight()
    const theme = useTheme()
    const musicInfo = usePlayerMusicInfo()
    const longPressedRef = useRef(false)
    const [measuredHeight, setMeasuredHeight] = useState(0)
    const playlistRef = useRef<PlayerPlaylistType>(null)
    const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
    const picOpacity = useSettingValue('theme.picOpacity')
    const bottomPlayerBgOpacity = useSettingValue('theme.bottomPlayerBgOpacity')
    const bottomPlayerBgRadius = useSettingValue('theme.bottomPlayerBgRadius')
    const isSwipeToShowPlaylist = useSettingValue('player.isSwipeToShowPlaylist')
    const isOldPlayerStyle = useSettingValue('player.isOldPlayerStyle')
    // 底部播放器布局：true=旧版固定布局（流式占位，内容不被遮挡），false=悬浮胶囊
    const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
    const isCoverCircular = useSettingValue('player.isCoverCircular')
    // 悬浮底栏位置调节：左边距只收左边缘（右侧始终不动，窗口变窄即缩小），
    // 下边距把整个悬浮窗从底部抬高
    const floatingPlayerLeftMargin = useSettingValue('player.floatingPlayerLeftMargin') ?? 0
    const floatingPlayerBottomMargin = useSettingValue('player.floatingPlayerBottomMargin') ?? 0
    // 液态玻璃：仅悬浮样式（isHome 且非横屏固定布局内容列挂载）可开。
    // 横屏固定布局的播放栏在内容列「内部」，而折射源是包住内容列的容器，挂玻璃会录制到自身（递归），
    // 所以内容列挂载点一律回退普通半透明底。
    const liquidGlassEnabled = useSettingValue('player.liquidGlassEnabled')
    // 设备不支持（Android 13 以下 / iOS）时一律 false：否则底色被改成透明、玻璃又不画，背景会凭空消失
    const glassActive =
      liquidGlassEnabled === true && isLiquidGlassSupported() && isHome && !insideContentColumn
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
      if (!musicInfo.id) {
        return
      }
      navigations.pushPlayDetailScreen(componentId)
    }, [componentId, musicInfo.id])

    const handleShowPlaylist = () => {
      // 播放详情页是栈顶时不弹播放列表（避免与详情页内的列表入口重复）；
      // 若它只是被专辑/歌手等页面盖住，则正常弹出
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
              <TouchableOpacity
                style={[styles.menuBtn, { width: rb(46), height: rb(46) }]}
                onPress={handleShowPlaylist}
              >
                <Icon name="menu" color={theme['c-button-font']} rawSize={ri(22)} />
              </TouchableOpacity>
            )}
          </View>
        </>
      )

      return (
        <View
          // 悬浮 host 覆盖在内容上，自身空白区域必须放行触摸（box-none）；
          // 固定布局是普通流式元素，保持默认即可
          pointerEvents={isFixedBottomPlayer ? 'auto' : 'box-none'}
          onLayout={handlePlayerBarLayout}
          style={[
            isFixedBottomPlayer ? styles.fixedPlayerWrapper : styles.floatingPlayerHost,
            isFixedBottomPlayer
              ? {
                  // 在内容列内（横屏固定样式恢复旧版挂载点）时，侧栏自己占满全高，
                  // 播放器不需要为它让位；只有仍在根部横跨全宽时才需要 inset。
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
                // 玻璃开启时底色让位给折射层（阴影保留），关闭时保持原半透明底；
                // 同时放开裁剪：玻璃层的投影留白要画出胶囊边界之外
                overflow: glassActive ? 'visible' : 'hidden',
                backgroundColor:
                  glassActive
                    ? 'transparent'
                    : `rgba(${bgRgb}, ${bottomPlayerBgOpacity / 100})`,
                borderRadius: bottomPlayerBgRadius ?? 16,
                paddingVertical: rb(10),
                paddingLeft: rb(12),
                paddingRight: rb(12),
              },
            ]}
            {...panResponder.panHandlers}
          >
            {/* 液态玻璃折射层：垫在内容之下（首个子节点 = 最底层） */}
            {glassActive ? <LiquidGlass enabled radius={bottomPlayerBgRadius ?? 16} /> : null}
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

    const handlePlayerBarLayout = useCallback((e: LayoutChangeEvent) => {
      setMeasuredHeight(e.nativeEvent.layout.height)
    }, [])

    return (
      // 固定布局下播放器在流式布局中占位、不覆盖任何内容，
      // 消费方（多选栏等）据此贴到列表底部，传 0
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
    // paddingBottom 由运行时计算（见 PLAYER_BOTTOM_GAP + useBottomInset），此处不再写死
    paddingTop: 4,
    // ⚠️ 层序只留 zIndex，不能有 elevation（2026-10-03 修「悬浮播放栏盖住侧边栏底部控件」）：
    // Android 的 elevation 是 RenderNode 的 Z 值，会在最终合成阶段把这个 View 抬到
    // 同一父容器（DrawerLayoutFixed 的 host）里所有兄弟之上 —— 抽屉遮罩的 zIndex 1000
    // 属于 RN 的绘制顺序机制，压不住 Z。层序需求「内容 < 播放栏 < 侧边栏」只能靠 zIndex：
    // 内容无 z / 播放栏 50 / 抽屉遮罩 1000，三者同父时由 RN 排序保证。
    zIndex: 50,
  },
  // 旧版固定布局：普通流式元素，占位在页面底部，内容区自动收缩不被遮挡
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
