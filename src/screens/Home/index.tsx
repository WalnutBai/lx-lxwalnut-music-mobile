import { useCallback, useEffect, useRef, useState } from 'react'
import { Animated, Dimensions, Easing, StyleSheet, View } from 'react-native'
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
import { isHomeOnTop } from './Vertical/v3BackNav'
// 工具页覆盖层：返回键要能关掉它（它不切 nav，只能靠全局状态判断）
import { closeToolPage, getToolPage } from '@/core/toolOverlay'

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
      /*
        2026-11-04：这里以前只打印一行"触发 → 返回=true"，看不出**走了哪个分支**。
        下面每个分支都带编号打日志，日志能直接回答"这一下到底被谁吃了"。
      */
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

      // 栈顶不是首页（公告/版本弹窗、详情页…）→ 让位，别再退下面的层
      if (!isHomeOnTop()) {
        log('👉 让位（栈顶不是首页）→ 返回 false')
        return false
      }

      /*
        ⚠️ 工具页（插件 / 主题 / 下载 / 小爱 / 设置）现在都在**覆盖层**里，
        `navActiveId` 始终是下面那个实体页（日志：`nav=nav_love` 而 `settingDetailTitle="数据管理"`）。
        所以旧判断 `nav === 'nav_setting'` 永远不成立，返回直接掉到"再按一次退出"。
        这里补上覆盖层分支，并且在设置子页时先退子页 —— 与 `Main.back` 同一套语义。
      */
      const toolPage = getToolPage()
      if (toolPage) {
        if (toolPage === 'setting' && settingDetail) {
          log('👉 分支0 设置子页退层（覆盖层内）→ 返回 true')
          requestSettingDetailBack()
          return true
        }
        log(`👉 分支0 关闭工具页覆盖层 ${toolPage} → 返回 true`)
        closeToolPage()
        return true
      }

      if (online && consumeOnlinePlaylistBack()) {
        log('👉 分支1 在线歌单退层 → 返回 true')
        return true
      }

      if (nav === 'nav_setting' && settingDetail) {
        log('👉 分支2 设置子页退层（pager 内）→ 返回 true')
        requestSettingDetailBack()
        return true
      }

      if (mylistBack && nav === 'nav_love') {
        log('👉 分支3 我的列表退层 → 返回 true')
        mylistBack()
        return true
      }

      if (nav === 'nav_setting') {
        log('👉 分支4 设置页（无子页）→ 返回 false（交给系统）')
        return false
      }

      if (nav === 'nav_play_history') {
        log('👉 分支5 播放历史退层 → 返回 true')
        setNavActiveId(commonState.lastNavActiveId)
        return true
      }

      const now = Date.now()
      if (lastBackPressed.current && now - lastBackPressed.current < 2000) {
        log('👉 分支6 双击退出 App')
        exitApp('System Back Double Press')
        return true
      }

      lastBackPressed.current = now
      log('👉 分支7 首次按返回 → 提示"再按一次退出" → 返回 true')
      toast(t('exit_app_tip_double_press'))
      return true
    }, [t]),
    'Home'
  )

  return (
    <>
      <PageContent allowDynamicBackground={dynamicBgApplied}>
        <View style={styles.root}>
          {isHorizontalMode ? (
            <Horizontal componentId={componentId} />
          ) : (
            <Vertical componentId={componentId} floatingPlayerSlot={floatingPlayerBar} />
          )}
          {isHorizontalMode ? floatingPlayerBar : null}
          {!hideBottomPlayer &&
            !playerBarInContentColumn &&
            isFixedBottomPlayer && <PlayerBar componentId={componentId} isHome />}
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
