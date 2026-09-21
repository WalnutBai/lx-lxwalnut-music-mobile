import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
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

/**
 * 安全读取动画值当前值（仅供取证日志使用）。
 * ⚠️ 必须双重防御：部分 Hermes 构建里 const 的 TDZ 未严格生效，声明前读取会得到 undefined
 * （此时直接 `.__getValue()` 会抛「Cannot read property '__getValue' of undefined」并整树崩溃）。
 * 取证代码绝不能反过来把 App 搞崩，所以这里可选链 + try/catch 全兜住，读不到就返回 undefined。
 */
const readLiveOffset = (value?: { __getValue?: () => number }) => {
  try {
    return value?.__getValue?.()
  } catch {
    return undefined
  }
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

    // ── [取证] 抽屉几何变化史（定位冷启动「先展开一半再收回」，取证完毕后连区块一起删除）──
    // 抽屉可见宽度 = 自身宽度 drawerWidth + 当前偏移 offset（闭合时应为 -drawerWidth）。
    // 只要宽度变大而偏移还是旧值，就会露出「新宽 - 旧宽」，随后被纠回 —— 正是肉眼看到的“先展开再收回”。
    // 所以这里把每一次宽度/偏移变化连同当时的 offset 实际值一起打印出来。
    // ⚠️ 必须放在 offset 声明之后，否则取 offset 会命中 TDZ 直接崩。
    const drawerDebugPrevRef = useRef<string>('')
    {
      const currentOffset = readLiveOffset(offset as unknown as { __getValue?: () => number })
      const key = [
        `direction=${drawerPosition}`,
        `screenWidth=${screenWidth}`,
        `percentage=${percentage}`,
        `maxWidth=${maxWidth}`,
        `drawerWidth=${drawerWidth}`,
        `hiddenOffset=${hiddenOffset}`,
        `liveOffset=${String(currentOffset)}`,
      ].join(' ')
      if (drawerDebugPrevRef.current !== key) {
        console.log(`[DrawerFix][geometry] ${drawerDebugPrevRef.current || '(首次)'} => ${key}`)
        drawerDebugPrevRef.current = key
      }
    }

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
      // ── [取证] 记录每一次关闭动作的来源调用栈 ──
      console.log(
        `[DrawerFix][closeDrawer] called openRef=${openRef.current} mounted=${mountedRef.current} hiddenOffset=${hiddenOffset} stack=\n${new Error('trace').stack}`
      )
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
      // ── [取证] 记录每一次展开动作的来源调用栈 ──
      // 冷启动若非用户点击也出现展开，栈里会直接写出是哪个模块 emit 了 changeMenuVisible(true)。
      console.log(
        `[DrawerFix][openDrawer] called openRef=${openRef.current} mounted=${mountedRef.current} drawerWidth=${drawerWidth} hiddenOffset=${hiddenOffset} stack=\n${new Error('trace').stack}`
      )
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

    // ⚠️ 必须是 useLayoutEffect（在绘制前同步），不能用 useEffect（绘制后才执行）：
    // 抽屉宽度随窗口尺寸变化而每次渲染重算，但 offset 这个 Animated 值只在首次渲染创建一次。
    // 若把纠正放在 useEffect，宽度变大的那一次会先按旧偏移画出一帧（露出「新宽-旧宽」），
    // 下一帧才被拉回去 —— 表现为冷启动时侧边栏先展开一段、随后又自动收回。
    // useLayoutEffect 在 commit 之后、绘制之前同步执行，可以彻底消掉这一帧。
    useLayoutEffect(() => {
      const liveOffset = readLiveOffset(offset as unknown as { __getValue?: () => number })
      if (typeof liveOffset === 'number' && liveOffset !== hiddenOffset) {
        console.log(
          `[DrawerFix][resync] 几何变化后重同步偏移 ${liveOffset} => ${hiddenOffset}（绘制前，不应被肉眼看到）drawerWidth=${drawerWidth} direction=${drawerPosition} mounted=${mountedRef.current} open=${openRef.current}`
        )
      }
      offset.stopAnimation()
      if (!mountedRef.current) offset.setValue(hiddenOffset)
    }, [drawerPosition, drawerWidth, hiddenOffset, offset])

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
  /*
    ⚠️ overflow 必须显式为 hidden：RN 的 Android View **默认不裁剪子元素**
    （ReactViewGroup.java 的 mOverflow 默认为 null，只有显式 hidden/scroll 才走裁剪）。
    抽屉关闭时整体 translateX(-drawerWidth) 移出屏幕，只要内容画得比抽屉宽就会溢出到屏幕上：
    侧栏开启动态背景后，GradientBackground 在容器 onLayout 之前用「窗口宽度」当画布宽
    （本机 375 vs 抽屉 262），多出的 113dp 正好画在屏幕左边缘 —— 肉眼看就是
    「侧边栏打开了一半」，等容器测出真实宽度后又缩回去，即「突然收回」。
    显式裁剪后，任何子元素都不可能画到抽屉外面，这条不变量由抽屉自己保证。
  */
  drawer: { position: 'absolute', top: 0, bottom: 0, elevation: 1001, overflow: 'hidden' },
  edgeHandle: { position: 'absolute', bottom: 0, width: EDGE_WIDTH, zIndex: 999, elevation: 999 },
  edgeHandleLeft: { left: 0 },
  edgeHandleRight: { right: 0 },
})

export default DrawerLayoutFixed
