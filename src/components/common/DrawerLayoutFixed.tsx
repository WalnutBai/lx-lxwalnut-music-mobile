import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'
import {
  Dimensions,
  PanResponder,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import Animated, {
  Easing as RNEasing,
  Extrapolation,
  ReduceMotion,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { type COMPONENT_IDS, HEADER_HEIGHT } from '@/config/constant'
import { setDrawerTransitioning } from './drawerTransition'
import { drawerProbeTransition } from '@/utils/drawerPerfProbe'
import { usePageVisible, useStatusbarHeight } from '@/store/common/hook'
import { useWindowSize } from '@/utils/hooks'
import { scaleSizeH } from '@/utils/pixelRatio'

interface Props {
  children: React.ReactNode
  widthPercentage: number
  widthPercentageMax?: number
  drawerPosition?: 'left' | 'right'
  drawerLockMode?: 'unlocked' | 'locked-closed' | 'locked-open'
  drawerBackgroundColor?: string
  renderNavigationView: () => React.ReactNode
  onDrawerClose?: () => void
  style?: StyleProp<ViewStyle>
  visibleNavNames?: COMPONENT_IDS[]
  swipeEnabled?: boolean
  overlayContent?: React.ReactNode
  sourceNativeId?: string
  /**
   * 常驻左栏模式（2026-11-03 用户口径 A）：
   * 抽屉展开时不铺遮罩、不拦截内容区触摸 —— 抽屉就是一块常驻面板，
   * 用户可以在它开着的同时操作右边的页面（也正是"切页时抽屉保持展开"的前提）。
   */
  persistent?: boolean
}

export interface DrawerLayoutFixedType {
  openDrawer: () => void
  closeDrawer: () => void
  /**
   * 无动画收起到屏外。用于「整块推走」的收尾：那一刻宿主已经停在 -W、
   * 抽屉本来就在屏幕外，这里只是把状态落成关闭，不能再来一次滑出动画。
   */
  closeDrawerInstant: () => void
  /**
   * 无动画展开。用在「工具页返回实体页」那一刻：抽屉要看起来一直开着，
   * 而不是关掉再滑出来（2026-11-03 用户要求）。
   */
  openDrawerInstant: () => void
}

const OPEN_DURATION = 300
const CLOSE_DURATION = 260
const SWIPE_THRESHOLD = 0.35
const EDGE_WIDTH = 16
const EDGE_TRIGGER_DISTANCE = 12

const DrawerLayoutFixed = forwardRef<DrawerLayoutFixedType, Props>(
  (
    {
      children,
      widthPercentage,
      widthPercentageMax,
      drawerPosition = 'left',
      drawerLockMode = 'unlocked',
      drawerBackgroundColor = 'white',
      renderNavigationView,
      onDrawerClose,
      style,
      visibleNavNames = [],
      swipeEnabled = true,
      overlayContent,
      sourceNativeId,
      persistent = false,
    },
    ref
  ) => {
    const statusbarHeight = useStatusbarHeight()
    const headerHeight = statusbarHeight + scaleSizeH(HEADER_HEIGHT)
    const { width: windowWidth } = useWindowSize()
    const screenWidth =
      Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : Dimensions.get('window').width
    const percentage = Number.isFinite(widthPercentage) && widthPercentage > 0 ? widthPercentage : 1
    const maxWidth =
      Number.isFinite(widthPercentageMax) && widthPercentageMax > 0
        ? widthPercentageMax
        : screenWidth
    const drawerWidth = Math.max(1, Math.min(Math.floor(screenWidth * percentage), maxWidth))
    const hiddenOffset = drawerPosition === 'left' ? -drawerWidth : drawerWidth

    const openRef = useRef(false)
    const transitionRef = useRef(0)
    const gestureStartRef = useRef(hiddenOffset)
    const offset = useSharedValue(hiddenOffset)

    const transitionActiveRef = useRef(false)
    const reportTransition = useCallback((active: boolean) => {
      if (transitionActiveRef.current === active) return
      transitionActiveRef.current = active
      drawerProbeTransition(active)
      setDrawerTransitioning(active)
    }, [])
    useEffect(
      () => () => {
        if (transitionActiveRef.current) {
          transitionActiveRef.current = false
          drawerProbeTransition(false)
          setDrawerTransitioning(false)
        }
      },
      []
    )

    const overlayRef = useRef<View>(null)
    const setOverlayTouch = useCallback(
      (touchable: boolean) => {
        overlayRef.current?.setNativeProps({
          // 常驻模式下只让抽屉本身吃触摸（box-none），内容区照常可用
          pointerEvents: touchable ? (persistent ? 'box-none' : 'auto') : 'none',
        })
      },
      [persistent]
    )

    /*
      `persistent` 可能在抽屉**已经展开**时翻转（切到「工具」页 / 从工具页切走）。
      它只在开合动画结束时写一次，所以这里补一次同步：否则遮罩虽然已被条件渲染移除，
      overlay 层本身仍留着 `pointerEvents: auto`，会把右侧页面整块挡住。
    */
    useEffect(() => {
      setOverlayTouch(openRef.current)
    }, [persistent, setOverlayTouch])

    const animateTo = useCallback(
      (toValue: number, duration: number, token: number, onFinished?: () => void) => {
        const finishOnJS = (finished: boolean) => {
          if (finished && transitionRef.current === token) {
            onFinished?.()
          }
        }
        offset.value = withTiming(
          toValue,
          {
            duration,
            easing: RNEasing.out(RNEasing.cubic),
            reduceMotion: ReduceMotion.Never,
          },
          (finished) => {
            'worklet'
            runOnJS(finishOnJS)(finished === true)
          }
        )
      },
      [offset]
    )

    const closeDrawer = useCallback(() => {
      // 「抽屉自己关了」时靠这行定位是谁调的（2026-11-03）
      if (__DEV__) console.log('[侧边栏][打点] closeDrawer 被调用')
      if (drawerLockMode === 'locked-open' || !openRef.current) return
      openRef.current = false
      const token = ++transitionRef.current
      cancelAnimation(offset)
      reportTransition(true)
      if (transitionRef.current !== token || openRef.current) return
      animateTo(hiddenOffset, CLOSE_DURATION, token, () => {
        if (transitionRef.current !== token || openRef.current) return
        offset.value = hiddenOffset
        onDrawerClose?.()
        setOverlayTouch(false)
        reportTransition(false)
      })
    }, [
      animateTo,
      drawerLockMode,
      hiddenOffset,
      offset,
      onDrawerClose,
      reportTransition,
      setOverlayTouch,
    ])

    const openDrawer = useCallback(() => {
      /*
        汉堡点了没反应时，只有两种可能（2026-11-03 加日志定位）：
        ① `drawerLockMode === 'locked-closed'` —— 被设置子页 / 全屏详情锁死；
        ② `openRef.current` 已经是 true —— 状态卡在"已打开"，视觉上却是关的。
        这行日志把两个值都打出来，以后失效直接看它。
      */
      if (__DEV__) {
        console.log(
          `[侧边栏][打点] openDrawer 请求 lockMode=${drawerLockMode ?? 'none'} openRef=${openRef.current}`
        )
      }
      if (drawerLockMode === 'locked-closed') {
        if (__DEV__) console.log('[侧边栏][打点] openDrawer 被 locked-closed 拦下')
        return
      }
      /*
        ⚠️ 不再因 `openRef.current === true` 提前返回（2026-11-03 第二次修「时不时失效」）。
        那个 ref 只是"状态说是打开"，一旦因为动画被打断 / instant 关闭路径没走到，
        它就会卡在 true，而视觉上抽屉是关的 —— 之后每次点汉堡都会被这行 return 吃掉，
        表现为"隔一阵就点不开了，重载又好了"。
        打开流程本身是幂等的（重置偏移 → 重新 animate），所以直接往下走即可。
      */
      if (openRef.current && __DEV__) {
        console.log('[侧边栏][打点] openRef=true 但状态可疑，按打开重新走一遍')
      }
      openRef.current = true
      const token = ++transitionRef.current
      cancelAnimation(offset)
      offset.value = hiddenOffset
      reportTransition(true)
      if (transitionRef.current !== token || !openRef.current) return
      animateTo(0, OPEN_DURATION, token, () => {
        if (transitionRef.current !== token || !openRef.current) return
        setOverlayTouch(true)
        reportTransition(false)
      })
    }, [
      animateTo,
      drawerLockMode,
      hiddenOffset,
      offset,
      reportTransition,
      setOverlayTouch,
      OPEN_DURATION,
    ])

    const closeDrawerInstant = useCallback(() => {
      if (!openRef.current) return
      openRef.current = false
      transitionRef.current++
      cancelAnimation(offset)
      offset.value = hiddenOffset
      reportTransition(false)
      /*
        Defer the drawer state flip to the next frame.

        `setOverlayTouch(false)` re-renders the whole drawer (menu items, backdrop,
        wallpaper) and it used to land in the very frame where the page transition starts -
        `Main.goTo` calls `notifyHomePageSettle()` right before `setTransition`. On device
        that showed up as a 19-21ms gap on the transition's first frames, every time.

        By the next frame the drawer is already parked off-screen (offset was set above),
        so the overlay cannot be touched in between.
      */
      requestAnimationFrame(() => {
        setOverlayTouch(false)
        onDrawerClose?.()
      })
    }, [cancelAnimation, hiddenOffset, offset, onDrawerClose, reportTransition, setOverlayTouch])

    /**
     * 瞬间展开（无滑入动画）。
     * 用途（2026-11-03）：从工具页返回实体页时，抽屉要看起来"一直开着"，
     * 而不是"关掉又滑出来" —— 用户要求「进入非实体界面后侧栏不关闭」。
     */
    const openDrawerInstant = useCallback(() => {
      if (openRef.current) return
      openRef.current = true
      transitionRef.current++
      cancelAnimation(offset)
      offset.value = 0
      setOverlayTouch(true)
      reportTransition(false)
    }, [cancelAnimation, offset, reportTransition, setOverlayTouch])

    useImperativeHandle(
      ref,
      () => ({ openDrawer, closeDrawer, closeDrawerInstant, openDrawerInstant }),
      [closeDrawer, closeDrawerInstant, openDrawer, openDrawerInstant]
    )

    usePageVisible(
      visibleNavNames,
      useCallback(
        (isPageVisible) => {
          if (!isPageVisible) closeDrawer()
        },
        [closeDrawer]
      )
    )

    useEffect(() => {
      if (drawerLockMode === 'locked-closed') closeDrawer()
      else if (drawerLockMode === 'locked-open') openDrawer()
    }, [closeDrawer, drawerLockMode, openDrawer])

    useLayoutEffect(() => {
      cancelAnimation(offset)
      if (!openRef.current) offset.value = hiddenOffset
      reportTransition(false)
    }, [drawerPosition, drawerWidth, hiddenOffset, offset, reportTransition])

    const settleAfterGesture = useCallback(
      (shouldClose: boolean) => {
        if (shouldClose) {
          closeDrawer()
          return
        }
        const token = ++transitionRef.current
        cancelAnimation(offset)
        reportTransition(true)
        animateTo(0, OPEN_DURATION, token, () => {
          if (transitionRef.current !== token) return
          setOverlayTouch(true)
          reportTransition(false)
        })
      },
      [animateTo, closeDrawer, offset, reportTransition, setOverlayTouch]
    )

    const updateDraggedOffset = useCallback(
      (gestureDx: number) => {
        const nextOffset =
          drawerPosition === 'left'
            ? Math.min(0, Math.max(hiddenOffset, gestureStartRef.current + gestureDx))
            : Math.max(0, Math.min(hiddenOffset, gestureStartRef.current + gestureDx))
        offset.value = nextOffset
      },
      [drawerPosition, hiddenOffset, offset]
    )

    const beginEdgeGesture = useCallback(() => {
      if (drawerLockMode === 'locked-closed' || openRef.current) return
      transitionRef.current++
      openRef.current = true
      gestureStartRef.current = hiddenOffset
      cancelAnimation(offset)
      offset.value = hiddenOffset
      reportTransition(true)
    }, [drawerLockMode, hiddenOffset, offset, reportTransition])

    const edgePanResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => false,
          onMoveShouldSetPanResponder: (_, gesture) => {
            if (!swipeEnabled || drawerLockMode === 'locked-closed' || openRef.current) return false
            const startedAtEdge =
              drawerPosition === 'left'
                ? gesture.x0 <= EDGE_WIDTH
                : gesture.x0 >= screenWidth - EDGE_WIDTH
            const movingInward =
              drawerPosition === 'left'
                ? gesture.dx > EDGE_TRIGGER_DISTANCE
                : gesture.dx < -EDGE_TRIGGER_DISTANCE
            return (
              startedAtEdge && movingInward && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5
            )
          },
          onPanResponderGrant: beginEdgeGesture,
          onPanResponderMove: (_, gesture) => updateDraggedOffset(gesture.dx),
          onPanResponderRelease: (_, gesture) => {
            const shouldOpen =
              drawerPosition === 'left'
                ? gesture.dx >= drawerWidth * SWIPE_THRESHOLD
                : gesture.dx <= -drawerWidth * SWIPE_THRESHOLD
            settleAfterGesture(!shouldOpen)
          },
          onPanResponderTerminate: closeDrawer,
        }),
      [
        beginEdgeGesture,
        closeDrawer,
        drawerLockMode,
        drawerPosition,
        drawerWidth,
        screenWidth,
        settleAfterGesture,
        swipeEnabled,
        updateDraggedOffset,
      ]
    )

    const drawerPanResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => false,
          onMoveShouldSetPanResponder: (_, gesture) =>
            Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15 && Math.abs(gesture.dx) > 4,
          onPanResponderGrant: () => {
            cancelAnimation(offset)
            gestureStartRef.current = offset.value
            reportTransition(true)
          },
          onPanResponderMove: (_, gesture) => updateDraggedOffset(gesture.dx),
          onPanResponderRelease: (_, gesture) => {
            const shouldClose =
              drawerPosition === 'left'
                ? gesture.dx <= -drawerWidth * SWIPE_THRESHOLD
                : gesture.dx >= drawerWidth * SWIPE_THRESHOLD
            settleAfterGesture(shouldClose)
          },
          onPanResponderTerminate: () => settleAfterGesture(false),
        }),
      [
        drawerPosition,
        drawerWidth,
        offset,
        reportTransition,
        settleAfterGesture,
        updateDraggedOffset,
      ]
    )

    const drawerAnimatedStyle = useAnimatedStyle(
      () => ({ transform: [{ translateX: offset.value }] }),
      []
    )

    const backdropAnimatedStyle = useAnimatedStyle(() => {
      return {
        opacity: interpolate(
          offset.value,
          drawerPosition === 'left' ? [hiddenOffset, 0] : [0, hiddenOffset],
          drawerPosition === 'left' ? [0, 0.45] : [0.45, 0],
          Extrapolation.CLAMP
        ),
      }
    }, [drawerPosition, hiddenOffset])

    return (
      <View style={styles.host}>
        <View style={styles.source} nativeID={sourceNativeId} collapsable={false}>
          {children}
        </View>
        {overlayContent}
        {swipeEnabled ? (
          <View
            {...edgePanResponder.panHandlers}
            style={[
              styles.edgeHandle,
              { top: headerHeight },
              drawerPosition === 'left' ? styles.edgeHandleLeft : styles.edgeHandleRight,
            ]}
          />
        ) : null}
        <View ref={overlayRef} pointerEvents="none" style={styles.overlay}>
          {persistent ? null : (
            <TouchableWithoutFeedback onPress={closeDrawer}>
              <Animated.View
                style={[StyleSheet.absoluteFillObject, styles.backdrop, backdropAnimatedStyle]}
              />
            </TouchableWithoutFeedback>
          )}
          <Animated.View
            {...drawerPanResponder.panHandlers}
            style={[
              styles.drawer,
              style,
              {
                width: drawerWidth,
                backgroundColor: drawerBackgroundColor,
                [drawerPosition]: 0,
              },
              drawerAnimatedStyle,
            ]}
          >
            {renderNavigationView()}
          </Animated.View>
        </View>
      </View>
    )
  }
)

const styles = StyleSheet.create({
  host: { flex: 1 },
  source: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 1000 },
  backdrop: { backgroundColor: '#000' },
  drawer: { position: 'absolute', top: 0, bottom: 0, overflow: 'hidden' },
  edgeHandle: { position: 'absolute', bottom: 0, width: EDGE_WIDTH, zIndex: 999 },
  edgeHandleLeft: { left: 0 },
  edgeHandleRight: { right: 0 },
})

export default DrawerLayoutFixed
