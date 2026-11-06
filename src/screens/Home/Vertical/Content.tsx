import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Dimensions,
  InteractionManager,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native'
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

import ToolOverlay from './ToolOverlay'

const MAX_WIDTH = scaleSizeW(420)

const Content = ({
  componentId,
  floatingPlayerSlot,
  fixedPlayerSlot,
  downloadBallSlot,
}: {
  componentId: string
  floatingPlayerSlot?: React.ReactNode
  fixedPlayerSlot?: React.ReactNode
  downloadBallSlot?: React.ReactNode
}) => {
  const drawer = useRef<DrawerLayoutFixedType>(null)
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
  /*
    Height of the fixed bottom player bar, measured where it is actually laid out
    (`overlayContent` inside the drawer host). The global `playerBarMetrics` value is
    deliberately 0 in fixed mode (PlayerBar/index.tsx:316), so it cannot be used here.
  */
  const [fixedBarHeight, setFixedBarHeight] = useState(0)
  const fixedBarHeightRef = useRef(0)
  const handleFixedBarLayout = useCallback((e: LayoutChangeEvent) => {
    const next = Math.round(e.nativeEvent.layout.height)
    if (next === fixedBarHeightRef.current) return
    fixedBarHeightRef.current = next
    setFixedBarHeight(next)
  }, [])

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

  /*
    Rotation: the drawer must snap back to the closed state immediately.
    After a rotation `drawerWidth / hiddenOffset` have changed, while the drawer's reanimated
    `offset` and the overlay's `pointerEvents` are still computed for the old size - the sidebar
    looks closed but a full-screen overlay is still eating touches, so every button on the home
    page and in the sidebar stops responding (2026-11-05 report: after landscape back to
    portrait, "xiaomi sync / plugin manager / theme manager ..." were all dead).
  */
  const prevWindowWidthRef = useRef(windowWidth)
  useEffect(() => {
    if (!windowWidth || prevWindowWidthRef.current === windowWidth) return
    prevWindowWidthRef.current = windowWidth
    drawer.current?.closeDrawerInstant()
  }, [windowWidth])

  const hostWidth = Math.max(1, Math.round(windowWidth || Dimensions.get('window').width || 360))
  const hostTranslateStyle = useMemo(() => ({}), [])

  useEffect(() => {
    homePageTransitionProgress.stopAnimation()
    homePageTransitionProgress.setValue(0)
  }, [])

  useEffect(
    () =>
      registerHomePageSettle(() => {
              drawer.current?.closeDrawerInstant()
      }),
      []
      )
      useEffect(
      () =>
        registerHomePageOpenInstant(() => {
          drawer.current?.openDrawerInstant()
        }),
      []
      )

  return (
    <View style={styles.transitionHost}>
      <Animated.View style={[styles.transitionLayer, hostTranslateStyle]}>
        <DrawerLayoutFixed
          ref={drawer}
          widthPercentage={0.82}
          widthPercentageMax={MAX_WIDTH}
          visibleNavNames={[COMPONENT_IDS.home]}
          drawerPosition={drawerLayoutPosition}
          drawerLockMode={undefined}
          renderNavigationView={navigationView}
          sourceNativeId={LIQUID_GLASS_SOURCE_ID}
          edgeBottomInset={fixedPlayerSlot ? fixedBarHeight : 0}
          overlayContent={
            floatingPlayerSlot || fixedPlayerSlot || downloadBallSlot ? (
              <>
                {floatingPlayerSlot}
                {fixedPlayerSlot ? (
                  <View collapsable={false} onLayout={handleFixedBarLayout}>
                    {fixedPlayerSlot}
                  </View>
                ) : null}
                {downloadBallSlot}
              </>
            ) : null
          }
        >
          <Main />
        </DrawerLayoutFixed>
      </Animated.View>

      <ToolOverlay />
    </View>
  )
}

const styles = {
  transitionHost: {
    flex: 1,
    overflow: 'hidden' as const,
  },
  transitionLayer: {
    flex: 1,
  },
}

export default Content
