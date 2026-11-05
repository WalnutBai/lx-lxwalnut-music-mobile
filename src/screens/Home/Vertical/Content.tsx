import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Dimensions, InteractionManager, useWindowDimensions, View } from 'react-native'
import DrawerNav from './DrawerNav'
import Main from './Main'
import { useSettingValue } from '@/store/setting/hook'
import { COMPONENT_IDS } from '@/config/constant'
import DrawerLayoutFixed, {
  type DrawerLayoutFixedType,
} from '@/components/common/DrawerLayoutFixed'
import { scaleSizeW } from '@/utils/pixelRatio'
import { LIQUID_GLASS_SOURCE_ID } from '@/components/player/PlayerBar/LiquidGlass'
import { setNavActiveId } from '@/core/common'
import commonState from '@/store/common/state'
import {
  homePageTransitionProgress,
  registerHomePageOpenInstant,
  registerHomePageSettle,
} from './homePageTransition'
// 工具页覆盖层：只盖在上面，实体页与侧边栏完全不动
import ToolOverlay from './ToolOverlay'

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

  /*
    抽屉锁定状态变化时打一条（2026-11-03 侧边栏失效排查）：
    锁上之后汉堡会永远点不开，而"什么时候锁的"往往发生在别的页面。
    只在**状态翻转**时打印，不刷屏。
  */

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

  const { width: windowWidth } = useWindowDimensions()
  // 拿不到宽度时兜底，绝不能让位移距离变成 0 / NaN（那会让整块不动、页面全叠在一起）
  const hostWidth = Math.max(1, Math.round(windowWidth || Dimensions.get('window').width || 360))
  /*
    宿主**不再整块平移**（2026-11-03）：那一层包着 `DrawerLayoutFixed`（侧栏在里面），
    任何整块位移都会把侧栏带出屏幕。转场改由每页自己平移（`Main.tsx` 的 `PageLayer`），
    宿主与侧栏全程不动。`hostWidth` 仍给子节点做布局兜底。
  */
  const hostTranslateStyle = useMemo(() => ({}), [])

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
              drawer.current?.closeDrawerInstant()
      }),
      []
      )

      // 工具页返回实体页：抽屉**无动画**展开（看起来一直开着，而不是关掉再滑出来）
      useEffect(
      () =>
        registerHomePageOpenInstant(() => {
          drawer.current?.openDrawerInstant()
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
          /*
            ⚠️ **永不锁定抽屉**（2026-11-03 用户明确要求：侧边栏不允许被关闭）。
            以前这里会因 `settingDetailTitle`（设置子页）/ `isFullscreenDetail`（全屏详情计数）
            变成 `locked-closed`，副作用就是"进设置子页，抽屉被顺手关掉"，甚至泄漏后永久打不开。
            抽屉本来就压在覆盖层之下，锁它没有任何收益，只剩风险。
          */
          drawerLockMode={undefined}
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

      {/*
        工具页覆盖层（2026-11-03）：挂在 `DrawerLayoutFixed` **外面** ⇒ 层级高于抽屉。
        打开/关闭只动这一层，实体页与侧边栏焊在原地。
      */}
      <ToolOverlay />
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
}

export default Content
