import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Animated,
  Easing,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native'
import Aside from './Aside'
import StatusBar from '@/components/common/StatusBar'
import Header from './Header'
import Main from './Main'
import PlayerBar from '@/components/player/PlayerBar'
import { useSettingValue } from '@/store/setting/hook'
import { useHideBottomPlayer } from '@/hooks/useHideBottomPlayer'
import { setDrawerOpenState } from '@/utils/drawerOpenState'
import { createStyle } from '@/utils/tools'
import DrawerNav from '@/screens/Home/Vertical/DrawerNav'

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
  },
  content: {
    flex: 1,
    overflow: 'hidden',
  },

  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 100,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  panel: {
    height: '100%',
    overflow: 'hidden',
  },
})

export default ({ componentId }: { componentId: string }) => {
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const hideBottomPlayer = useHideBottomPlayer()
  const { width } = useWindowDimensions()

  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)

  const progress = useRef(new Animated.Value(0)).current

  const panelWidth = Math.min(420, Math.round(width * 0.42))
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-panelWidth, 0],
  })
  const backdropOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  })

  useEffect(() => {
    if (open) {
      setMounted(true)
      return
    }
    if (!mounted) return
    Animated.timing(progress, {
      toValue: 0,
      duration: 240,
      easing: Easing.out(Easing.poly(4)),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setMounted(false)
    })
  }, [open, mounted, progress])

  useEffect(() => {
    if (!mounted || !open) return
    progress.setValue(0)
    const raf = requestAnimationFrame(() => {
      Animated.timing(progress, {
        toValue: 1,
        duration: 300,
        easing: Easing.out(Easing.poly(4)),
        useNativeDriver: true,
      }).start()
    })
    return () => cancelAnimationFrame(raf)
  }, [mounted, open, progress])

  useEffect(() => {
    const handleVisible = (visible: boolean) => {
      if (!visible) setOpen(false)
    }
    global.app_event.on('changeMenuVisible', handleVisible)
    return () => {
      global.app_event.off('changeMenuVisible', handleVisible)
    }
  }, [])

  /*
    横屏详细侧栏的开合也同步给返回键（`drawerOpenState`）：
    返回键第一优先是"关侧栏"，横屏这份也必须入账，
    否则开着侧栏按返回会跑去切页 / 弹退出提示。
  */
  useEffect(() => {
    setDrawerOpenState(open)
  }, [open])
  useEffect(() => () => setDrawerOpenState(false), [])

  const toggleDrawer = useCallback(() => setOpen((v) => !v), [])

  return (
    <>
      <StatusBar />
      <View style={styles.container}>
        <Aside onLogoPress={toggleDrawer} />
        <View style={styles.content}>
          <Header />
          <Main />
          {!hideBottomPlayer && isFixedBottomPlayer ? (
            <PlayerBar componentId={componentId} isHome insideContentColumn />
          ) : null}
        </View>
        {mounted ? (
          <View style={styles.overlay}>
            {}
            <Animated.View
              style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]}
              pointerEvents={open ? 'auto' : 'none'}
            >
              <TouchableOpacity
                style={styles.backdrop}
                activeOpacity={1}
                onPress={() => setOpen(false)}
                accessibilityLabel="收起侧栏"
              />
            </Animated.View>
            {}
            <Animated.View
              style={[styles.panel, { width: panelWidth, transform: [{ translateX }] }]}
            >
              <DrawerNav />
            </Animated.View>
          </View>
        ) : null}
      </View>
    </>
  )
}
