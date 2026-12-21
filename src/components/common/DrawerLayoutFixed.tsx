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
import { setDrawerOpenState } from '@/utils/drawerOpenState'
import { drawerProbeTransition, type DrawerProbePhase } from '@/utils/drawerPerfProbe'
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
  edgeBottomInset?: number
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
 * Drawer drag test: horizontal-dominant and past a small threshold.
 * The drawer body is `DrawerNav` (a ScrollView), so vertical movement belongs to the list;
 * only a sideways drag counts as a drawer gesture (shared by the capture and move handlers).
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
      edgeBottomInset = 0,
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
    const blockPressRef = useRef(false)
    const instantRafRef = useRef<ReturnType<typeof requestAnimationFrame> | null>(null)
    const transitionKindRef = useRef<DrawerProbePhase>('transition')
    const reportTransition = useCallback((active: boolean, kind?: DrawerProbePhase) => {
      if (active && kind) transitionKindRef.current = kind
      if (transitionActiveRef.current === active) return
      transitionActiveRef.current = active
      drawerProbeTransition(active, undefined, transitionKindRef.current)
    }, [])
    useEffect(
      () => () => {
        if (transitionActiveRef.current) {
          transitionActiveRef.current = false
          drawerProbeTransition(false, undefined, transitionKindRef.current)
        }
        if (instantRafRef.current != null) {
          cancelAnimationFrame(instantRafRef.current)
          instantRafRef.current = null
        }
        setDrawerOpenState(false)
      },
      []
    )

    const overlayRef = useRef<View>(null)
    const setOverlayTouch = useCallback(
      (touchable: boolean) => {
        const next = touchable ? (persistent ? 'box-none' : 'auto') : 'none'
        if (__DEV__) console.log(`[Drawer] overlay pointerEvents -> ${next}`)
        overlayRef.current?.setNativeProps({
          pointerEvents: next,
        })
      },
      [persistent]
    )

    useEffect(() => {
      setOverlayTouch(openRef.current)
    }, [persistent, setOverlayTouch])

    /*
      Size changes (rotation / split screen): reposition by the current open state.
      `offset` is a reanimated shared value seeded once with `hiddenOffset`; it does not follow
      a width change by itself, so after rotating the drawer can sit at the old coordinate
      (half open, or fully off screen), and the overlay touch flag can stay at the `auto` it
      got when the drawer opened - an invisible layer then swallows taps on the whole screen.
      That is the 2026-11-05 report: "after landscape back to portrait, the sidebar and every
      button of the tool list are dead".
    */
    const prevHiddenOffsetRef = useRef(hiddenOffset)
    useEffect(() => {
      if (prevHiddenOffsetRef.current === hiddenOffset) return
      if (__DEV__) {
        console.log(
          `[Drawer] hiddenOffset ${prevHiddenOffsetRef.current} -> ${hiddenOffset} open=${openRef.current}`
        )
      }
      prevHiddenOffsetRef.current = hiddenOffset
      transitionRef.current++
      cancelAnimation(offset)
      if (openRef.current) {
        offset.value = 0
        gestureStartRef.current = 0
        setOverlayTouch(true)
      } else {
        offset.value = hiddenOffset
        gestureStartRef.current = hiddenOffset
        setOverlayTouch(false)
        setDrawerOpenState(false)
      }
      reportTransition(false)
      blockPressRef.current = false
    }, [hiddenOffset, cancelAnimation, offset, reportTransition, setOverlayTouch])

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
      const token = ++transitionRef.current
      cancelAnimation(offset)
      reportTransition(true, 'close')
      blockPressRef.current = true
      if (transitionRef.current !== token || openRef.current) return
      animateTo(hiddenOffset, CLOSE_DURATION, token, () => {
        if (transitionRef.current !== token || openRef.current) return
        offset.value = hiddenOffset
        onDrawerClose?.()
        setOverlayTouch(false)
        setDrawerOpenState(false)
        blockPressRef.current = false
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

    const handleBackdropPress = useCallback(() => {
      if (blockPressRef.current) return
      closeDrawer()
    }, [closeDrawer])

    const openDrawer = useCallback(() => {
      if (drawerLockMode === 'locked-closed' || openRef.current) return
      openRef.current = true
      setDrawerOpenState(true)
      const token = ++transitionRef.current
      cancelAnimation(offset)
      offset.value = hiddenOffset
      reportTransition(true, 'open')
      blockPressRef.current = true
      setOverlayTouch(true)
      if (transitionRef.current !== token || !openRef.current) return
      animateTo(0, OPEN_DURATION, token, () => {
        if (transitionRef.current !== token || !openRef.current) return
        blockPressRef.current = false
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
      blockPressRef.current = false
      /*
        Defer the drawer state flip to the next frame.

        `setOverlayTouch(false)` re-renders the whole drawer (menu items, backdrop,
        wallpaper) and it used to land in the very frame where the page transition starts -
        `Main.goTo` calls `notifyHomePageSettle()` right before `setTransition`. On device
        that showed up as a 19-21ms gap on the transition's first frames, every time.

        By the next frame the drawer is already parked off-screen (offset was set above),
        so the overlay cannot be touched in between.
      */
      if (instantRafRef.current != null) cancelAnimationFrame(instantRafRef.current)
      instantRafRef.current = requestAnimationFrame(() => {
        instantRafRef.current = null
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
      blockPressRef.current = false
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
        reportTransition(true, 'settleOpen')
        blockPressRef.current = true
        setOverlayTouch(true)
        animateTo(0, OPEN_DURATION, token, () => {
          if (transitionRef.current !== token) return
          blockPressRef.current = false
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
      reportTransition(true, 'edgeGesture')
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
            Capture is required to receive the gesture at all (2026-11-05 report: "the sidebar
            cannot be swiped closed, only closed by hand"): the drawer body is `DrawerNav`, a
            whole `ScrollView` plus a pile of Touchables, and the native ScrollView grabs the
            responder on move without looking at the direction - so the parent's
            `onMoveShouldSetPanResponder` almost never runs and the drag is eaten by the list.
            Looking at it in the capture phase lets the parent take only horizontal-dominant
            drags and leave vertical ones to the list.
          */
          onMoveShouldSetPanResponderCapture: (_, gesture) => isDrawerDrag(gesture),
          // Once taken, do not hand it back to the inner ScrollView or the drag ends halfway.
          onPanResponderTerminationRequest: () => false,
          onPanResponderGrant: () => {
            cancelAnimation(offset)
            gestureStartRef.current = offset.value
            reportTransition(true, 'drawerGesture')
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
      () => {
        const x = offset.value
        return {
          transform: [{ translateX: x }],
          // The translated drawer can still leave a visible edge when fully closed.
          opacity: x === hiddenOffset ? 0 : 1,
        }
      },
      [hiddenOffset]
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
              { top: headerHeight, bottom: edgeBottomInset },
              drawerPosition === 'left' ? styles.edgeHandleLeft : styles.edgeHandleRight,
            ]}
          />
        ) : null}
        <View ref={overlayRef} pointerEvents="none" style={styles.overlay}>
          {persistent ? null : (
            <TouchableWithoutFeedback onPress={handleBackdropPress}>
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
  edgeHandle: { position: 'absolute', width: EDGE_WIDTH, zIndex: 999 },
  edgeHandleLeft: { left: 0 },
  edgeHandleRight: { right: 0 },
})

export default DrawerLayoutFixed
