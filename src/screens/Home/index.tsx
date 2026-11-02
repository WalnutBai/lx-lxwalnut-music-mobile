import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, Dimensions, Easing, StyleSheet, View } from 'react-native'
import { useHorizontalMode } from '@/utils/hooks'
import PageContent from '@/components/PageContent'
import PlayerBar from '@/components/player/PlayerBar'
import { setComponentId, setNavActiveId, exitApp, requestSettingDetailBack } from '@/core/common'
import { COMPONENT_IDS, PLAYER_BAR_SAFE_HEIGHT } from '@/config/constant'
import Horizontal from './Horizontal'
import Vertical from './Vertical'
import { isDockLayout } from './Vertical/uiLayout'
import { navigations } from '@/navigation'
import ArtistSelectorManager from '@/components/ArtistSelectorManager'
import settingState from '@/store/setting/state'
import { useI18n } from '@/lang'
import { BackHandler } from 'react-native'
import { toast } from '@/utils/tools'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { useBackHandler } from '@/utils/hooks/useBackHandler.ts'
import { useSettingValue } from '@/store/setting/hook'
import { useHideHomeHeader } from '@/store/common/hook'
import { useHideBottomPlayer } from '@/hooks/useHideBottomPlayer'
import { useMeasuredPlayerBarHeight } from '@/store/playerBarMetrics'
import { getMylistBackHandler } from '@/utils/mylistBackState'
import { consumeOnlinePlaylistBack } from '@/utils/onlinePlaylistBackState'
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
import DownloadBall from '@/components/DownloadBall'
import ContextSearchManager from '@/components/ContextSearchManager'
import VideoPlayerManager from '@/components/VideoPlayerManager.tsx'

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
  const isDockShell = isDockLayout()
  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const playerBarInContentColumn = isHorizontalMode && isFixedBottomPlayer
  /*
    设置 / 插件管理 / 下载管理不显示底部播放器（2026-11-02 用户要求）。
    判定收敛在 `useHideBottomPlayer()`，三个挂载点 + 底部留白都消费它，不在这里另写 navId 比较。
  */
  const hideBottomPlayer = useHideBottomPlayer()
  /*
    显隐过渡（2026-11-02 用户要求）：「渐渐地缩回去，从上至下缩到屏幕外侧，然后再从下至上展开」。

    隐藏时**不能直接卸载** PlayerBar（那样是瞬间消失），保持挂载、用 `translateY` 把整条推到
    屏幕下方之外；恢复时再推回原位。位移量 = 播放栏实测高度（已含胶囊 + 上下内距 + 底部安全区）
    + 用户设的悬浮下边距 + 余量；实测还没上报时退回 `PLAYER_BAR_SAFE_HEIGHT`。
  */
  const measuredPlayerHeight = useMeasuredPlayerBarHeight()
  const floatingBottomMargin = useSettingValue('player.floatingPlayerBottomMargin') ?? 0
  const playerOutDistance =
    Math.max(measuredPlayerHeight, PLAYER_BAR_SAFE_HEIGHT) + Math.max(floatingBottomMargin, 0) + 12
  /** 0 = 在位、1 = 完全出屏 */
  const playerHiddenAnim = useRef(new Animated.Value(hideBottomPlayer ? 1 : 0)).current
  /*
    动画进行中给这一层打 `renderToHardwareTextureAndroid`：把播放器子树先栅格化成一张纹理，
    移动时只做合成、不重绘内部（胶囊阴影 / 液态玻璃 / 封面）—— 这是上一版「看着还掉帧」的直接解法：
    一个全屏尺寸的图层每帧重画一次子树，在真机上就是一顿一顿的。
    动画一结束立刻摘掉，否则玻璃会一直冻在旧纹理上。
  */
  const [playerAnimating, setPlayerAnimating] = useState(false)
  useEffect(() => {
    // 连续切换（点设置又马上返回）时先停掉上一段，否则两个动画抢同一个 Value，接缝处会顿一下
    playerHiddenAnim.stopAnimation()
    setPlayerAnimating(true)
    const animation = hideBottomPlayer
      ? Animated.timing(playerHiddenAnim, {
          toValue: 1,
          duration: 280,
          // 加速离开：起步慢、越滑越快，像被底部吸出去。
          // 原来那版是 inOut(cubic) + 定长，起步就全速、结尾又线性收住，观感就是「死板」。
          easing: Easing.bezier(0.55, 0.06, 1, 0.55),
          useNativeDriver: true,
        })
      : Animated.spring(playerHiddenAnim, {
          toValue: 0,
          // 进场用弹簧而不是定长曲线：减速收尾自带物理感，不会「啪」地钉在原位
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
  const playerTransform = [
    {
      translateY: playerHiddenAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, playerOutDistance],
      }),
    },
    {
      // 「缩」的那一下：边下滑边收拢一点，比纯平移更像被收起（纯位移是「滑走」，不是「缩回去」）
      scale: playerHiddenAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] }),
    },
  ]
  // 悬浮播放栏实例：只有「悬浮样式」才需要；横屏固定布局由 Horizontal 在内容列内渲染，
  // 固定布局由下方流式挂载点渲染（两者都在这之后）
  const floatingPlayerBar =
    playerBarInContentColumn || isFixedBottomPlayer ? null : (
      /*
        动画外壳必须铺满整个宿主（`styles.floatingPlayerSlot`）：
        PlayerBar 内部是按 `position:absolute; bottom:0` 定位的，只有父级铺满它，
        `translateY` 才是「整条往下移出屏幕」而不是在内容流里平移一块。
        `pointerEvents="box-none"`：铺满的层自身不吃触摸，否则设置页整屏都点不动。
      */
      <Animated.View
        pointerEvents="box-none"
        renderToHardwareTextureAndroid={playerAnimating}
        shouldRasterizeIOS={playerAnimating}
        style={[styles.floatingPlayerSlot, { transform: playerTransform }]}
      >
        <PlayerBar componentId={componentId} isHome />
      </Animated.View>
    )
  const dynamicBgApplied = isDynamicBg && dynamicBgGlobal
  const enableHomeGradient = dynamicBgApplied && bgStyle === 'trueGaussianGradient'

  useEffect(() => {
    const handleDimensionsChange = ({
      window,
      screen,
    }: {
      window: { width: number; height: number }
      screen: { width: number; height: number }
    }) => {}
    const subscription = Dimensions.addEventListener('change', handleDimensionsChange)
    return () => {
      subscription.remove()
    }
  }, [])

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
      if (commonState.componentIds.length > 1) return false
      if (ONLINE_PLAYLIST_GROUP.includes(commonState.navActiveId) && consumeOnlinePlaylistBack()) {
        return true
      }
      if (
        commonState.navActiveId === 'nav_setting' &&
        (commonState.settingDetailTitle || global.lx.settingDetailActive)
      ) {
        requestSettingDetailBack()
        return true
      }
      const mylistBack = getMylistBackHandler()

      if (mylistBack && commonState.navActiveId === 'nav_love') {
        mylistBack()
        return true
      }

      if (commonState.navActiveId === 'nav_setting') return false

      if (commonState.navActiveId === 'nav_play_history') {
        setNavActiveId(commonState.lastNavActiveId)
        return true
      }

      const now = Date.now()
      if (lastBackPressed.current && now - lastBackPressed.current < 2000) {
        exitApp('System Back Double Press')
        return true
      }

      lastBackPressed.current = now
      toast(t('exit_app_tip_double_press'))
      return true
    }, [t])
  )

  return (
    <>
      <PageContent
        allowDynamicBackground={dynamicBgApplied}
        enableGradientBg={enableHomeGradient}
      >
        <View style={styles.root}>
          {isHorizontalMode ? (
            <Horizontal componentId={componentId} />
          ) : (
            <Vertical componentId={componentId} floatingPlayerSlot={floatingPlayerBar} />
          )}
          {isHorizontalMode ? floatingPlayerBar : null}
          {!hideBottomPlayer && !playerBarInContentColumn && isFixedBottomPlayer && !isDockShell && (
            <PlayerBar componentId={componentId} isHome />
          )}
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
      <DownloadBall />
      <ContextSearchManager />
    </>
  )
}

const styles = {
  root: {
    flex: 1,
    position: 'relative' as const,
  },
  /**
   * 悬浮播放器的**动画外壳**（显隐过渡用，见上方 `playerHiddenAnim`）。
   *
   * 必须铺满整个宿主：PlayerBar 自己是 `position:absolute; bottom:0`，
   * 父级不铺满的话它会按内容流定位，`translateY` 出来的效果是「在流里平移一块」。
   * `zIndex: 50` 与原来的 PlayerBar 同档（外壳接管了层级，内层那份不再单独对外生效）。
   */
  floatingPlayerSlot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
  },
}
