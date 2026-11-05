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
      {}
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
          overlayContent={floatingPlayerSlot}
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
