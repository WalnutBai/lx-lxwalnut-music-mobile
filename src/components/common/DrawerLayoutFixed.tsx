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
import { setDrawerOpenState } from '@/utils/drawerOpenState'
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
  persistent?: boolean
}

export interface DrawerLayoutFixedType {
  openDrawer: () => void
  closeDrawer: () => void
  
  closeDrawerInstant: () => void
  openDrawerInstant: () => void
}

const OPEN_DURATION = 300
const CLOSE_DURATION = 260
const SWIPE_THRESHOLD = 0.25
/** px/ms: a flick counts even when it travels less than SWIPE_THRESHOLD. */
const SETTLE_VELOCITY = 0.3
/**
 * 抽屉拖拽判定：**横向为主**且位移过阈值。
 * 抽屉内容是 `DrawerNav`（内含 ScrollView），纵向必须让给列表滚动，
 * 所以只有"横着拖"才算抽屉手势（capture 与 move 两处共用这一条）。
 */
const isDrawerDrag = (gesture: { dx: number; dy: number }) =>
  Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15 && Math.abs(gesture.dx) > 4

const EDGE_WIDTH = 24
const EDGE_TRIGGER_DISTANCE = 6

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
          
          pointerEvents: touchable ? (persistent ? 'box-none' : 'auto') : 'none',
        })
      },
      [persistent]
    )

    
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
      if (drawerLockMode === 'locked-open' || !openRef.current) return
      openRef.current = false
      setDrawerOpenState(false)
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
      if (drawerLockMode === 'locked-closed') return
      openRef.current = true
      setDrawerOpenState(true)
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
      setDrawerOpenState(false)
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

    const openDrawerInstant = useCallback(() => {
      if (openRef.current) return
      openRef.current = true
      setDrawerOpenState(true)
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
      setDrawerOpenState(true)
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
              startedAtEdge && movingInward && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2
            )
          },
          onPanResponderGrant: beginEdgeGesture,
          onPanResponderMove: (_, gesture) => updateDraggedOffset(gesture.dx),
          onPanResponderRelease: (_, gesture) => {
            const dragged = drawerPosition === 'left' ? gesture.dx : -gesture.dx
            const velocity = drawerPosition === 'left' ? gesture.vx : -gesture.vx
            const shouldOpen =
              dragged >= drawerWidth * SWIPE_THRESHOLD || velocity > SETTLE_VELOCITY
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
          onMoveShouldSetPanResponder: (_, gesture) => isDrawerDrag(gesture),
          /*
            ⚠️ 必须用 **capture** 才能拿到手势（2026-11-05 用户报「侧栏无法侧滑退出，只能手动关」）：
            抽屉内容是 `DrawerNav`，里面是一整个 `ScrollView` + 一堆 Touchable。
            RN 的原生 ScrollView 会在 move 阶段直接把 responder 抢走（它不看方向），
            父级的 `onMoveShouldSetPanResponder` 因此几乎永远轮不到 —— 拖动就被列表吃掉了。
            capture 阶段父级先看一眼：**只抢"横向为主"的拖动**，纵向留给列表滚动。
          */
          onMoveShouldSetPanResponderCapture: (_, gesture) => isDrawerDrag(gesture),
          // 抓住之后不让内部 ScrollView 再抢回去，否则拖到一半就断
          onPanResponderTerminationRequest: () => false,
          onPanResponderGrant: () => {
            cancelAnimation(offset)
            gestureStartRef.current = offset.value
            reportTransition(true)
          },
          onPanResponderMove: (_, gesture) => updateDraggedOffset(gesture.dx),
          onPanResponderRelease: (_, gesture) => {
            const dragged = drawerPosition === 'left' ? -gesture.dx : gesture.dx
            const velocity = drawerPosition === 'left' ? -gesture.vx : gesture.vx
            const shouldClose =
              dragged >= drawerWidth * SWIPE_THRESHOLD || velocity > SETTLE_VELOCITY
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
