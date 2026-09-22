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
import { drawerLog, getActiveGaussianLayers } from '@/utils/webPlayerLog'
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

    // ── 抽屉几何变化（定位冷启动「先展开一半再收回」；仅在数值真的变化时记一行）──
    // 抽屉可见宽度 = 自身宽度 drawerWidth + 当前偏移 offset（闭合时应为 -drawerWidth）。
    // 只要宽度变大而偏移还是旧值，就会露出「新宽 - 旧宽」，随后被纠回 —— 正是肉眼看到的“先展开再收回”。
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
        drawerLog('几何', `${drawerDebugPrevRef.current || '(首次)'} => ${key}`)
        drawerDebugPrevRef.current = key
      }
    }

    const setMountedState = useCallback((value: boolean) => {
      mountedRef.current = value
      setMounted(value)
    }, [])

    // ── 打开/关闭过渡的性能采样（取证侧边栏掉帧）──
    // 采样的是 JS 线程每帧间隔，配合「设定时长 vs 实际耗时」判定卡顿落点：
    //   ① JS 帧间隔正常，但抽屉肉眼掉帧且实际耗时 >> 设定时长 → 卡在原生渲染/合成
    //      （图层、elevation + overflow 裁剪、背后内容着色器每帧重绘等）
    //   ② JS 帧间隔本身就大 → 卡在 JS 侧（挂载子树、图片解码、过渡期大量重渲染）
    const perfRef = useRef<{ id: number | null; times: number[] }>({ id: null, times: [] })

    const startFrameSampling = useCallback(() => {
      const st = perfRef.current
      st.times = []
      const tick = () => {
        st.times.push(Date.now())
        st.id = requestAnimationFrame(tick)
      }
      st.id = requestAnimationFrame(tick)
    }, [])

    const stopFrameSampling = useCallback((label: string, settingDuration: number) => {
      const st = perfRef.current
      if (st.id !== null) {
        cancelAnimationFrame(st.id)
        st.id = null
      }
      const times = st.times
      const count = times.length
      if (count < 2) {
        drawerLog('性能', `${label}：可采样帧数不足`, { 帧数: count })
        return
      }
      let maxGap = 0
      let sumGap = 0
      let jankFrames = 0
      for (let i = 1; i < count; i++) {
        const gap = times[i] - times[i - 1]
        sumGap += gap
        if (gap > maxGap) maxGap = gap
        if (gap > 32) jankFrames++
      }
      drawerLog('性能', `${label}完成`, {
        设定时长: settingDuration,
        实际耗时: times[count - 1] - times[0],
        帧数: count,
        平均帧间隔: Math.round(sumGap / (count - 1)),
        最长帧间隔: maxGap,
        掉帧数: jankFrames,
      })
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
      drawerLog('关闭', '执行关闭过渡', { drawerWidth, duration: CLOSE_DURATION })
      startFrameSampling()
      animateTo(hiddenOffset, CLOSE_DURATION, token, () => {
        if (transitionRef.current !== token || openRef.current) return
        offset.setValue(hiddenOffset)
        setMountedState(false)
        onDrawerClose?.()
        stopFrameSampling('关闭', CLOSE_DURATION)
      })
    }, [animateTo, drawerLockMode, hiddenOffset, offset, onDrawerClose, setMountedState])

    const openDrawer = useCallback(() => {
      if (drawerLockMode === 'locked-closed' || openRef.current) return
      openRef.current = true
      const token = ++transitionRef.current
      offset.stopAnimation()
      const needMount = !mountedRef.current
      let mountCost = 0
      if (needMount) {
        offset.setValue(hiddenOffset)
        // setMounted 会同步触发抽屉子树 reconcile/commit —— 首次打开时这段耗时直接吃掉动画第一帧
        const t0 = Date.now()
        setMountedState(true)
        mountCost = Date.now() - t0
      }
      drawerLog('打开', '执行打开过渡', {
        needMount,
        挂载耗时: mountCost,
        drawerWidth,
        duration: OPEN_DURATION,
        // 抽屉平移期间，底下每存在一层真高斯模糊，就要多付一遍「全区域重新模糊」的成本。
        // 这里把当前还活着的模糊层列出来 —— 用来确认设置开关是否真的把那一层关掉了。
        活跃真高斯层: getActiveGaussianLayers(),
      })
      startFrameSampling()
      animateTo(0, OPEN_DURATION, token, () => stopFrameSampling('打开', OPEN_DURATION))
    }, [
      animateTo,
      drawerLockMode,
      hiddenOffset,
      offset,
      setMountedState,
      startFrameSampling,
      stopFrameSampling,
      drawerWidth,
      OPEN_DURATION,
    ])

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
        drawerLog('几何', `几何变化后重同步偏移 ${liveOffset} => ${hiddenOffset}（绘制前，不应被肉眼看到）`, {
          drawerWidth,
          direction: drawerPosition,
          mounted: mountedRef.current,
          open: openRef.current,
        })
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
  /*
    ⚠️ 这里绝对不能把 elevation 当 z-index 用（原来的 1000/1001/999 就是这个问题）。
    Android 的 elevation 是「抬高并投影」而非层序：值多大，RenderThread 就要在视图外侧
    扩张多大的阴影区并按九宫格每帧合成（单位 dp，3x 屏上 1001dp ≈ 3000px）。
    overlay 是全屏常驻层，drawer 每帧 translateX 都会让它在同一帧里重新 dirty，
    于是每帧都要重付一遍「全屏阴影合成」的 GPU fillrate。

    典型症状（与本次侧边栏卡顿完全吻合）：
      · JS/main thread 满帧、rAF 掉帧 0 —— 因为负担在 RenderThread/GPU，JS 采样测不到
      · 画面稳定掉到低帧而非随机抖动 —— 固定成本
      · 关闭背景图 / 高斯模糊 / 一切动效开关后依然卡 —— 与渲染内容无关，是层参数本身

    层序交给同父容器内的 zIndex 即可：overlay 本来就是 host 的最后一个子节点，天然在最上层。
    同项目 BgTuneDebugOverlay.tsx:590 已写明过同一条结论（全屏层加 elevation 会出现
    「高程合成边界」）。
  */
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 1000 },
  /*
    ⚠️ 关闭态**不要**给 overlay 加 display:'none'（曾试过，2026-09-22 实测后已撤掉）。
    真机 gfxinfo 结论：关闭态这块 overlay 本来就是零成本 ——
      · overlay 自身没有背景色，不产生绘制；
      · backdrop 是不透明度 0 的纯黑矩形，等价于一次透明填充；
      · drawer 被 translateX(-drawerWidth) 整块移出屏幕，HWUI 直接剔除。
    所以「常驻挂载」并不带来每帧合成开销。
    而 display:'none' 会在每次打开时把整棵 DrawerNav 子树从 GONE 拉回 VISIBLE，
    强制重新 measure/layout，代价落在打开动画的前几帧 —— 实测帧耗时直方图里
    16/20/23ms 那几帧即由此产生。收益为零、代价明确，故回退。
  */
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
  // 只保留 8dp 的轻微投影观感（阴影面积随 elevation 线性变贵，不要再往上加）。
  // 它在 overlay 内部、是 backdrop 的后一个兄弟，层序天然正确，无需靠 elevation 抬高。
  drawer: { position: 'absolute', top: 0, bottom: 0, elevation: 8, overflow: 'hidden' },
  // 16dp 宽 × 全屏高，elevation 999 的阴影区同样是全屏级 —— 必须去掉，只留 zIndex。
  edgeHandle: { position: 'absolute', bottom: 0, width: EDGE_WIDTH, zIndex: 999 },
  edgeHandleLeft: { left: 0 },
  edgeHandleRight: { right: 0 },
})

export default DrawerLayoutFixed
