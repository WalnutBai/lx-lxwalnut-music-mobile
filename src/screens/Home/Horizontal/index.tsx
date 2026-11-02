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
  /* 详细侧栏浮层：铺满整个横屏容器，盖住左侧精简条 + 内容区。
     ⚠️ **不要加 elevation**：Android 上 elevation 会把该节点提升成独立硬件层，
     子节点的 `useNativeDriver` 位移动画在部分机型上会被整层扁平化 ——
     表现出来就是"没有平移，直接到位"。层级只用 `zIndex`。 */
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

/**
 * 横屏「双侧栏」：
 * - 左侧那条 68dp 的**精简图标条**（`Aside`）常驻；
 * - 点顶部 logo → 详细侧栏从左侧**整体左右平移**进来（复用 `Vertical/DrawerNav`，
 *   所以分组方框 / 背景层 / 排序拖动与竖屏完全同一套）。
 *
 * 动画口径照 `@react-navigation/drawer` 的 front 型：
 * **一条 progress 同时驱动「面板 translateX」和「遮罩透明度」**，
 * `Easing.out(poly(4))` 300ms —— 就是最朴素的左右平移，不做缩放/淡入之类的花活。
 */
export default ({ componentId }: { componentId: string }) => {
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const hideBottomPlayer = useHideBottomPlayer()
  const { width } = useWindowDimensions()

  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  /** 0 = 收在屏幕左侧外，1 = 完全展开 */
  const progress = useRef(new Animated.Value(0)).current
  // 横屏宽，详细侧栏最多占 42%（上限 420，与竖屏抽屉上限一致）
  const panelWidth = Math.min(420, Math.round(width * 0.42))
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-panelWidth, 0],
  })
  const backdropOpacity = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  })

  /*
    打开：**先挂载面板，下一帧再开始平移**。
    （同一帧里既挂载又起动画时，首帧还没布局，动画已经跑掉几十毫秒，
      出场时已滑了一大半，看起来就是"瞬间出现"。）
    关闭：平移回 -width，动画跑完再卸载。
  */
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

  // 侧栏里点任意一项 → DrawerNav 会发 changeMenuVisible(false)，这里跟着收起
  useEffect(() => {
    const handleVisible = (visible: boolean) => {
      if (!visible) setOpen(false)
    }
    global.app_event.on('changeMenuVisible', handleVisible)
    return () => {
      global.app_event.off('changeMenuVisible', handleVisible)
    }
  }, [])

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
            {/* 遮罩：同一条 progress 驱动透明度，面板滑多少它亮多少 */}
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
            {/* 面板：只有 translateX，没有缩放/淡入 —— 就是左右平移 */}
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
