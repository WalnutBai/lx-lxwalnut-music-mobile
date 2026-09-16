import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Dimensions,
  Easing,
  PanResponder,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { type COMPONENT_IDS, HEADER_HEIGHT } from '@/config/constant'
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
}

export interface DrawerLayoutFixedType {
  openDrawer: () => void
  closeDrawer: () => void
}

const OPEN_DURATION = 220
const CLOSE_DURATION = 180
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

    const [mounted, setMounted] = useState(false)
    const mountedRef = useRef(false)
    const openRef = useRef(false)
    const transitionRef = useRef(0)
    const gestureStartRef = useRef(hiddenOffset)
    const offset = useRef(new Animated.Value(hiddenOffset)).current

    const setMountedState = useCallback((value: boolean) => {
      mountedRef.current = value
      setMounted(value)
    }, [])

    const animateTo = useCallback(
      (toValue: number, duration: number, token: number, onFinished?: () => void) => {
        Animated.timing(offset, {
          toValue,
          duration,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start(({ finished }) => {
          if (finished && transitionRef.current === token) onFinished?.()
        })
      },
      [offset]
    )

    const closeDrawer = useCallback(() => {
      if (drawerLockMode === 'locked-open' || !mountedRef.current || !openRef.current) return
      openRef.current = false
      const token = ++transitionRef.current
      offset.stopAnimation()
      animateTo(hiddenOffset, CLOSE_DURATION, token, () => {
        if (transitionRef.current !== token || openRef.current) return
        offset.setValue(hiddenOffset)
        setMountedState(false)
        onDrawerClose?.()
      })
    }, [animateTo, drawerLockMode, hiddenOffset, offset, onDrawerClose, setMountedState])

    const openDrawer = useCallback(() => {
      if (drawerLockMode === 'locked-closed' || openRef.current) return
      openRef.current = true
      const token = ++transitionRef.current
      offset.stopAnimation()
      if (!mountedRef.current) {
        offset.setValue(hiddenOffset)
        setMountedState(true)
      }
      animateTo(0, OPEN_DURATION, token)
    }, [animateTo, drawerLockMode, hiddenOffset, offset, setMountedState])

    useImperativeHandle(ref, () => ({ openDrawer, closeDrawer }), [closeDrawer, openDrawer])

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

    useEffect(() => {
      offset.stopAnimation()
      if (!mountedRef.current) offset.setValue(hiddenOffset)
    }, [hiddenOffset, offset])

    const settleAfterGesture = useCallback(
      (shouldClose: boolean) => {
        if (shouldClose) {
          closeDrawer()
          return
        }
        const token = ++transitionRef.current
        offset.stopAnimation()
        animateTo(0, OPEN_DURATION, token)
      },
      [animateTo, closeDrawer, offset]
    )

    const updateDraggedOffset = useCallback(
      (gestureDx: number) => {
        const nextOffset =
          drawerPosition === 'left'
            ? Math.min(0, Math.max(hiddenOffset, gestureStartRef.current + gestureDx))
            : Math.max(0, Math.min(hiddenOffset, gestureStartRef.current + gestureDx))
        offset.setValue(nextOffset)
      },
      [drawerPosition, hiddenOffset, offset]
    )

    const beginEdgeGesture = useCallback(() => {
      if (drawerLockMode === 'locked-closed' || mountedRef.current) return
      transitionRef.current++
      openRef.current = true
      mountedRef.current = true
      gestureStartRef.current = hiddenOffset
      offset.stopAnimation()
      offset.setValue(hiddenOffset)
      setMounted(true)
    }, [drawerLockMode, hiddenOffset, offset])

    const edgePanResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => false,
          onMoveShouldSetPanResponder: (_, gesture) => {
            if (!swipeEnabled || drawerLockMode === 'locked-closed' || mountedRef.current) return false
            const startedAtEdge =
              drawerPosition === 'left'
                ? gesture.x0 <= EDGE_WIDTH
                : gesture.x0 >= screenWidth - EDGE_WIDTH
            const movingInward =
              drawerPosition === 'left'
                ? gesture.dx > EDGE_TRIGGER_DISTANCE
                : gesture.dx < -EDGE_TRIGGER_DISTANCE
            return startedAtEdge && movingInward && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5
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
            offset.stopAnimation((value) => {
              gestureStartRef.current = value
            })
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
      [drawerPosition, drawerWidth, offset, settleAfterGesture, updateDraggedOffset]
    )

    const backdropOpacity = offset.interpolate({
      inputRange: drawerPosition === 'left' ? [hiddenOffset, 0] : [0, hiddenOffset],
      outputRange: drawerPosition === 'left' ? [0, 0.45] : [0.45, 0],
      extrapolate: 'clamp',
    })

    return (
      <View style={styles.host}>
        {children}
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
        <View pointerEvents={mounted ? 'auto' : 'none'} style={styles.overlay}>
          <TouchableWithoutFeedback onPress={closeDrawer}>
            <Animated.View
              style={[StyleSheet.absoluteFillObject, styles.backdrop, { opacity: backdropOpacity }]}
            />
          </TouchableWithoutFeedback>
          <Animated.View
            {...drawerPanResponder.panHandlers}
            style={[
              styles.drawer,
              style,
              {
                width: drawerWidth,
                backgroundColor: drawerBackgroundColor,
                [drawerPosition]: 0,
                transform: [{ translateX: offset }],
              },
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
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 1000, elevation: 1000 },
  backdrop: { backgroundColor: '#000' },
  drawer: { position: 'absolute', top: 0, bottom: 0, elevation: 1001 },
  edgeHandle: { position: 'absolute', bottom: 0, width: EDGE_WIDTH, zIndex: 999, elevation: 999 },
  edgeHandleLeft: { left: 0 },
  edgeHandleRight: { right: 0 },
})

export default DrawerLayoutFixed
