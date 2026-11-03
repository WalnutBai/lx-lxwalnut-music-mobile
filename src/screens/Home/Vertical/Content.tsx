import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Dimensions, InteractionManager, useWindowDimensions, View } from 'react-native'
import DrawerNav from './DrawerNav'
import Main from './Main'
import PlayerBar from '@/components/player/PlayerBar'
import { isDockLayout } from './uiLayout'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useSettingDetailTitle, useHideHomeHeader } from '@/store/common/hook'
import { COMPONENT_IDS } from '@/config/constant'
import DrawerLayoutFixed, {
  type DrawerLayoutFixedType,
} from '@/components/common/DrawerLayoutFixed'
import { scaleSizeW } from '@/utils/pixelRatio'
import { useHideBottomPlayer } from '@/hooks/useHideBottomPlayer'
import { LIQUID_GLASS_SOURCE_ID } from '@/components/player/PlayerBar/LiquidGlass'
import { setNavActiveId } from '@/core/common'
import commonState from '@/store/common/state'
import { abcLog, homePageTransitionProgress, registerHomePageSettle } from './homePageTransition'

const MAX_WIDTH = scaleSizeW(420)

const Content = ({
  componentId,
  floatingPlayerSlot,
}: {
  componentId: string
  floatingPlayerSlot?: React.ReactNode
}) => {
  const drawer = useRef<DrawerLayoutFixedType>(null)
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
  const settingDetailTitle = useSettingDetailTitle()
  const isFullscreenDetail = useHideHomeHeader()
  const hideBottomPlayer = useHideBottomPlayer()
  const useDockShell = isDockLayout()
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const theme = useTheme()

  useEffect(() => {
    const handleSoloBack = () => {
      setNavActiveId(commonState.lastNavActiveId)
    }
    global.app_event.on('settingSoloBack', handleSoloBack)
    return () => {
      global.app_event.off('settingSoloBack', handleSoloBack)
    }
  }, [])

  useEffect(() => {
    const changeVisible = (visible: boolean) => {
      if (visible) {
        drawer.current?.openDrawer()
      } else {
        drawer.current?.closeDrawer()
      }
    }

    global.app_event.on('changeMenuVisible', changeVisible)

    return () => {
      global.app_event.off('changeMenuVisible', changeVisible)
    }
  }, [])

  const [navMounted, setNavMounted] = useState(false)
  useEffect(() => {
    const interaction = InteractionManager.runAfterInteractions(() => {
      setNavMounted(true)
    })
    const timer = setTimeout(() => {
      setNavMounted(true)
    }, 500)
    return () => {
      interaction.cancel()
      clearTimeout(timer)
    }
  }, [])
  const navigationView = useCallback(() => (navMounted ? <DrawerNav /> : null), [navMounted])
  // console.log('render drawer content')

  if (useDockShell) {
    return (
      <View style={styles.dockContainer}>
        <View style={styles.dockGlassSource} nativeID={LIQUID_GLASS_SOURCE_ID} collapsable={false}>
          <Main />
        </View>
        {isFullscreenDetail || hideBottomPlayer ? null : (
          <View style={styles.dockRow}>
            {isFixedBottomPlayer ? (
              <PlayerBar componentId={componentId} isHome />
            ) : (
              floatingPlayerSlot
            )}
          </View>
        )}
      </View>
    )
  }

  const { width: windowWidth } = useWindowDimensions()
  // 拿不到宽度时兜底，绝不能让位移距离变成 0 / NaN（那会让整块不动、页面全叠在一起）
  const hostWidth = Math.max(1, Math.round(windowWidth || Dimensions.get('window').width || 360))
  const hostTranslateStyle = useMemo(
    () => ({
      transform: [
        {
          translateX: homePageTransitionProgress.interpolate({
            inputRange: [0, 1],
            outputRange: [0, -hostWidth],
          }),
        },
      ],
    }),
    [hostWidth]
  )

  // 挂载即复位：绝不能让上一次会话残留的位移值(1)把宿主留在 -W
  useEffect(() => {
    homePageTransitionProgress.stopAnimation()
    homePageTransitionProgress.setValue(0)
  }, [])

  // 整块落定那一刻：抽屉已在屏幕外，把状态瞬间置为「关闭」
  useEffect(
    () =>
      registerHomePageSettle(() => {
        // ── [ABC] 取证（调完删） ──
        abcLog('⑥ 抽屉状态落为关闭')
        drawer.current?.closeDrawerInstant()
      }),
    []
  )

  return (
    /*
      ── 「整块推走」的位移层 ────────────────────────────────────────────────

      切页时**侧栏和当前页作为一整块**向左平移一屏，目标页从右侧进入 ——
      位移必须包在 `DrawerLayoutFixed` 外面：侧栏是它内部的 overlay，
      只有包住整个 host 才带得动侧栏。

      进度 `homePageTransitionProgress` 由 `Main.tsx` 驱动（点击 / 手势），
      落定时它会归零并把抽屉状态瞬间置为关闭（见 `registerHomePageSettle`），
      所以这里只负责"整块跟着进度左移"。
    */
    <View style={styles.transitionHost}>
      {/* 位移层自己**不裁切**：目标页在它右外侧一屏的位置，裁了就会被切掉（只由外层裁） */}
      <Animated.View style={[styles.transitionLayer, hostTranslateStyle]}>
        <DrawerLayoutFixed
          ref={drawer}
          widthPercentage={0.82}
          widthPercentageMax={MAX_WIDTH}
          visibleNavNames={[COMPONENT_IDS.home]}
          drawerPosition={drawerLayoutPosition}
          drawerLockMode={settingDetailTitle || isFullscreenDetail ? 'locked-closed' : undefined}
          renderNavigationView={navigationView}
          sourceNativeId={LIQUID_GLASS_SOURCE_ID}
          overlayContent={floatingPlayerSlot}
          /*
            ⚠️ **不要开 `persistent`**（2026-11-03 用户报「点空白处关不掉侧栏，只能拖」）。
            `persistent` 会撤掉遮罩、并把 overlay 的触摸改成 `box-none` —— 于是点空白处
            没有任何东西接收，抽屉只能靠左滑手势收起。

            现在的切页是「整块推走」：抽屉跟着位移滑出屏幕，落定时由
            `closeDrawerInstant()` 把状态落成关闭。所以不需要「常驻可操作」这条，
            普通遮罩模式（点遮罩即收起）才是对的。
          */
        >
          <Main />
        </DrawerLayoutFixed>
      </Animated.View>
    </View>
  )
}

const styles = {
  // 位移宿主（最外层）：唯一负责裁切的地方 —— 整块左移后那一屏不会画到屏幕外
  transitionHost: {
    flex: 1,
    overflow: 'hidden' as const,
  },
  // 位移层本身：不裁切，否则右外侧一屏的目标页会被切掉
  transitionLayer: {
    flex: 1,
  },
  dockRow: {
    width: '100%' as const,
    justifyContent: 'center' as const,
    zIndex: 50,
  },
  dockContainer: {
    flex: 1,
    position: 'relative' as const,
  },
  dockGlassSource: {
    flex: 1,
  },
}

export default Content
