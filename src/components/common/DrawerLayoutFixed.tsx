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
  Dimensions,
  PanResponder,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
// 开合动画走 reanimated 的 UI 线程通道（3.15.5，包里已在跑：core/player/lyricClock.ts:1、
// PlayDetail/components/SkiaWordLine.tsx:8）。平移值从此不经 JS 线程，无 Animated.timing
// 的 useNativeDriver 桥接往返。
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
import { drawerProbeTransition } from '@/utils/drawerPerfProbe' // 测量域埋点：__DEV__ 外为 no-op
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
  /**
   * 悬浮层插槽：渲染在 children（内容）之后、抽屉 overlay 之前。
   *
   * ⚠️ 层序依赖（2026-10-03 修复「悬浮播放栏盖住侧边栏底部 5 个控件」）：
   * 同父容器的绘制顺序决定上下关系，而**跨层级无效** —— 悬浮播放栏若挂在 Home 根部，
   * 与抽屉不在同一个父容器里，它的 elevation 会在 GPU 合成阶段把自己抬到整棵内容树
   *（含抽屉）之上，无论 JSX 渲染顺序怎么写。把它放进这里，三者成为同父兄弟：
   * 内容 → 悬浮插槽（zIndex 50）→ overlay（zIndex 1000），层序由三者共同保证。
   */
  overlayContent?: React.ReactNode
  /**
   * 内容容器的 nativeID：折射源类效果（如液态玻璃）按 nativeID 全树查找并逐帧采样。
   * 挂在这里而不是 DrawerLayoutFixed 外层，是为了让「抽屉」与「悬浮插槽」都落在源之外
   * ——源一旦包含效果视图自身，录制会自反馈。
   */
  sourceNativeId?: string
}

export interface DrawerLayoutFixedType {
  openDrawer: () => void
  closeDrawer: () => void
}

// 从容的减速观感（旧版原生抽屉 Scroller 约 250ms Decelerate；略拉长更优雅）
const OPEN_DURATION = 300
const CLOSE_DURATION = 260
const SWIPE_THRESHOLD = 0.35
const EDGE_WIDTH = 16
const EDGE_TRIGGER_DISTANCE = 12

/**
 * 开合动画期间是否给抽屉挂 hardware layer（renderToHardwareTextureAndroid）并为此付「两帧预热」。
 *
 * 现在**默认关闭**，理由：
 * 1. 平移值已迁到 reanimated UI 线程（useSharedValue + withTiming），抽屉只改 transform，
 *    HWUI 的 RenderNode 只被标脏自身，子节点的 display list 不会再录一遍 —— 原来「整棵
 *    DrawerNav 每帧重放绘制指令」这条前提在 native driver 时代就没被单独证过（当时实测到的
 *    真凶是 overlay/drawer 上的 elevation 屏障，已在 styles.overlay 注释里定案）。
 * 2. 挂 layer 的代价是明确的：纹理构建落在动画启动帧（原注释实测 25~29ms），因此必须插两帧
 *    预热，而这两帧是纯延迟 —— 用户按下到抽屉开始动的间隔 +2 帧（~33ms）。
 *
 * 这与「变快了」无关，是结构性取舍；帧率 A/B 由测帧出数。若真机上出现「整程均匀掉帧」，
 * 把这个常量置 true 即可原样恢复旧路径（layer + 两帧预热），两条分支都保留可回切。
 */
const DRAWER_HW_LAYER = false
/** 挂 layer 时纹理构建必须落在静止帧，否则与动画首帧叠成一帧大间隔（见上） */
const PREHEAT_FRAMES = DRAWER_HW_LAYER ? 2 : 0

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
    // 平移量的唯一来源：手势读写、动画起止、背景透明度插值全部只认这一个 shared value。
    // 旧版是「Animated.Value + gestureStartRef」两套坐标，拖拽起点在 grant 时单独再读一次，
    // 打断动画时就出现两个起点。现在 start 也从 offset.value 取（见 onPanResponderGrant），
    // 同一套坐标，手势与动画可任意互相打断。
    const offset = useSharedValue(hiddenOffset)

    // ── 开合状态出口（边沿通知，已去重）──
    // 只有 true/false 两个边沿，不逐帧；消费方（背景高斯层）据此在开合期间降级。
    // ⚠️ 单一通道：只走 `./drawerTransition` 的外部 store，**不开 props 回调**。
    //    上一版曾并行留过 onTransitionChange prop，全仓零消费点；两套并存会让「谁在推这条事实」
    //    说不清，也迟早出现某条路径忘记同步。要订阅就在消费点用 useDrawerTransitioning()。
    const transitionActiveRef = useRef(false)
    const reportTransition = useCallback((active: boolean) => {
      if (transitionActiveRef.current === active) return
      transitionActiveRef.current = active
      drawerProbeTransition(active) // 测量域：开/关/拖拽/回弹唯一收口，__DEV__ 外 no-op
      setDrawerTransitioning(active)
    }, [])
    // 卸载时归零：否则消费方停在「开合中」，冻结帧常驻会让换歌背景不刷新
    useEffect(
      () => () => {
        if (transitionActiveRef.current) {
          transitionActiveRef.current = false
          drawerProbeTransition(false) // 测量域：卸载也是一次过渡收尾，不然探针只能等超时
          setDrawerTransitioning(false)
        }
      },
      []
    )

    // ── 动画期 GPU 纹理缓存（hardware layer）──
    // 抽屉每帧平移时，若走普通路径，整棵 DrawerNav 子树的绘制指令每帧都要往帧缓冲重放一遍，
    // RenderThread 成本随内容树大小线性涨 —— 这就是展开掉帧的来源（elevation 归零后仍卡）。
    // 挂上 hardware layer 后，RenderThread 只在开头光栅化一次抽屉成 GPU 纹理，
    // 之后每帧动画仅做纹理搬运（blit），UI/Render 线程成本近似归零。
    // ⚠️ 动画/拖拽一结束必须摘掉：layer 常驻会让抽屉内 ScrollView 滚动的每一帧都重建纹理，反而更卡。
    // ⚠️ 2026-10-30：本路径改为由 DRAWER_HW_LAYER 把关，默认关闭（理由见该常量注释）。
    //    关闭时 begin/endLayer 是空操作 —— 连 setState 都不发，避免为一次无效果的层开关
    //    让抽屉整棵树重渲染（这会与动画首帧抢帧）。
    const [layered, setLayered] = useState(false)
    const beginLayer = useCallback(() => {
      if (DRAWER_HW_LAYER) setLayered(true)
    }, [])
    const endLayer = useCallback(() => {
      if (DRAWER_HW_LAYER) setLayered(false)
    }, [])

    // ── 触摸层直控（原生属性，不经 React 状态）──
    // 触摸层必须与「抽屉完全打开/完全闭合」同步：完全打开后 backdrop/抽屉收触摸，闭合后不挡下层。
    // ❌ 不能走 React state：置位挂在动画完成回调上，动画一旦被打断（finished=false）回调不执行，
    //    触摸层就永远停在 none —— 表现为抽屉开着但整层穿透（点击落到下层还能交互）。
    // ✅ setNativeProps 直接改原生属性，同一 JS tick 生效，无 commit 竞态；JSX 里固定 'none'
    //    常量使 React 永不覆写该属性，原生值由这里独占。
    const overlayRef = useRef<View>(null)
    const setOverlayTouch = useCallback((touchable: boolean) => {
      overlayRef.current?.setNativeProps({ pointerEvents: touchable ? 'auto' : 'none' })
    }, [])

    /** 预热帧：只有挂 hardware layer 时才需要（见 DRAWER_HW_LAYER 注释） */
    const afterPreheat = useCallback((run: () => void) => {
      if (PREHEAT_FRAMES === 0) {
        run()
        return
      }
      requestAnimationFrame(() => requestAnimationFrame(run))
    }, [])

    const animateTo = useCallback(
      (toValue: number, duration: number, token: number, onFinished?: () => void) => {
        // 完成回调跑在 UI 线程，碰 transitionRef / React 状态前必须 runOnJS 回 JS 线程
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
            // reanimated 默认服从系统「减弱动态效果」，会退化成瞬跳（Animated.timing 没有这行为）；
            // 显式 Never 保持开合观感与迁移前一致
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
      reportTransition(true)
      beginLayer()
      // 同打开：纹理构建放进静止帧，不与动画首帧叠加（只有挂 layer 时才有这一帧）
      afterPreheat(() => {
        if (transitionRef.current !== token || openRef.current) return
        animateTo(hiddenOffset, CLOSE_DURATION, token, () => {
          if (transitionRef.current !== token || openRef.current) return
          offset.value = hiddenOffset
          onDrawerClose?.()
          endLayer()
          setOverlayTouch(false)
          reportTransition(false)
        })
      })
    }, [
      animateTo,
      afterPreheat,
      beginLayer,
      drawerLockMode,
      endLayer,
      hiddenOffset,
      offset,
      onDrawerClose,
      reportTransition,
      setOverlayTouch,
    ])

    const openDrawer = useCallback(() => {
      if (drawerLockMode === 'locked-closed' || openRef.current) return
      openRef.current = true
      const token = ++transitionRef.current
      cancelAnimation(offset)
      offset.value = hiddenOffset
      reportTransition(true)
      beginLayer()
      // 挂 layer 时延迟两帧再启动动画：让 content 纹理在静止帧构建完成，
      // 避免纹理构建与动画首帧叠加成一帧大间隔（实测日志中的 25~29ms 即此）。
      // ⚠️ 本路径默认关闭（DRAWER_HW_LAYER=false），此时这里不再有额外延迟：
      //    「按下 → 抽屉开始动」的 2 帧延后随之消失。
      afterPreheat(() => {
        if (transitionRef.current !== token || !openRef.current) return
        animateTo(0, OPEN_DURATION, token, () => {
          if (transitionRef.current !== token || !openRef.current) return
          endLayer()
          setOverlayTouch(true)
          reportTransition(false)
        })
      })
    }, [
      animateTo,
      afterPreheat,
      beginLayer,
      drawerLockMode,
      endLayer,
      hiddenOffset,
      offset,
      reportTransition,
      setOverlayTouch,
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
    // 抽屉宽度随窗口尺寸变化而每次渲染重算，但 offset 这个平移值只在首次渲染创建一次。
    // 若把纠正放在 useEffect，宽度变大的那一次会先按旧偏移画出一帧（露出「新宽-旧宽」），
    // 下一帧才被拉回去 —— 表现为冷启动时侧边栏先展开一段、随后又自动收回。
    // useLayoutEffect 在 commit 之后、绘制之前同步执行，可以彻底消掉这一帧。
    // （迁到 shared value 后语义不变：JS 侧写入与本次 commit 的 props 同批下发。）
    useLayoutEffect(() => {
      cancelAnimation(offset)
      if (!openRef.current) offset.value = hiddenOffset
      // 上面这一 cancel 会掐掉进行中的过渡且不再走完成回调，开合标记必须在这里收尾，
      // 否则消费方会永久停在「开合中」（冻结帧常驻）。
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
        beginLayer()
        animateTo(0, OPEN_DURATION, token, () => {
          if (transitionRef.current !== token) return
          endLayer()
          setOverlayTouch(true)
          reportTransition(false)
        })
      },
      [animateTo, beginLayer, closeDrawer, endLayer, offset, reportTransition, setOverlayTouch]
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
      beginLayer()
    }, [beginLayer, drawerLockMode, hiddenOffset, offset, reportTransition])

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
            // 读共享值做起点 —— 与 updateDraggedOffset 的 delta 增量算法是同一套坐标。
            // reanimated 3 在 JS 线程读 .value 不阻塞，最坏晚一帧（≈1/60 行程）；
            // 拖拽本身按 dx 增量走，这个起点只定基准，不会累积漂移。
            cancelAnimation(offset)
            gestureStartRef.current = offset.value
            reportTransition(true)
            beginLayer()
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
        beginLayer,
        drawerPosition,
        drawerWidth,
        offset,
        reportTransition,
        settleAfterGesture,
        updateDraggedOffset,
      ]
    )

    // ── 动画样式：全部在 UI 线程算，不经 JS 线程重渲染 ──
    const drawerAnimatedStyle = useAnimatedStyle(
      () => ({ transform: [{ translateX: offset.value }] }),
      []
    )

    // 背景遮罩不透明度由同一个平移值插值，与抽屉位置严格同帧（旧版是两个独立的 Animated 节点，
    // 现在共用一条 shared value，插值在当前帧的 worklet 内一次算完）。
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
        {/*
          ⚠️ 故意不给 children 挂 hardware layer：
          全屏纹理要在动画启动帧构建（~25ms），与 300ms 减速曲线最快段叠加 = 「顿一下再猛弹」；
          且 backdrop alpha 每帧变化会让这层纹理的收益缩水。Home 内容的重放交给 GPU 直接扛，
          只保留抽屉纹理（见 layered）——它的构建面积只有抽屉条大小，首帧几乎无感。
          若低端机上出现整程均匀掉帧，再考虑恢复 content 纹理并推迟三帧启动。
        */}
        {/* 内容容器 = 折射源（nativeID 直传 JS string，无运行时开销；collapsable 必须关掉，
            否则 RN 会把这层「只有一个子节点」的 View 折叠掉、nativeID 随之丢失） */}
        <View style={styles.source} nativeID={sourceNativeId} collapsable={false}>
          {children}
        </View>
        {/* 悬浮层（底部播放栏等）：在内容之上、抽屉之下（层序说明见 overlayContent 注释） */}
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
        {/* 触摸层由 setNativeProps 直控（见 setOverlayTouch 注释），JSX 固定 'none' 仅作初始值 */}
        <View ref={overlayRef} pointerEvents="none" style={styles.overlay}>
          <TouchableWithoutFeedback onPress={closeDrawer}>
            <Animated.View
              style={[StyleSheet.absoluteFillObject, styles.backdrop, backdropAnimatedStyle]}
            />
          </TouchableWithoutFeedback>
          <Animated.View
            {...drawerPanResponder.panHandlers}
            renderToHardwareTextureAndroid={DRAWER_HW_LAYER && layered}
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
  // 折射源：撑满 host，抽屉/悬浮层都不在它内部
  source: { flex: 1 },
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
    ⚠️ elevation 只能是 0（2026-09-24 定位「展开必掉帧」的最终根因，与背景渲染无关）：
    RN 的 ReactViewGroup.drawChild 对 elevation > 0 的子节点会用 canvas.enableZ 包住整棵
    子树绘制（HWUI reorder barrier，模板缓冲 Z 排序，见 ReactViewGroup.java:860）。抽屉
    动画每帧平移，整个 DrawerNav 子树每帧都画在模板屏障里，RenderThread 批处理被打断；
    同时边界每帧变化导致阴影投影每帧重算。典型症状：JS 帧采样满帧、白主题无背景也卡、
    与内容无关 —— 正是层参数成本。旧版 DrawerLayoutAndroid 的父容器是原生 DrawerLayout
    （非 ReactViewGroup），阴影走 RenderNode 属性路径，没有这道屏障，所以从不卡。
    层序由同父容器绘制顺序保证：drawer 是 backdrop 的后一个兄弟，天然在上。留 8dp 也不行
    （barrier 只看 >0），要视觉分隔就在 drawer 内部放静态渐变条，别用 elevation。
  */
  /*
    ⚠️ overflow 必须显式为 hidden：RN 的 Android View **默认不裁剪子元素**
    （ReactViewGroup.java 的 mOverflow 默认为 null，只有显式 hidden/scroll 才走裁剪）。
    抽屉关闭时整体 translateX(-drawerWidth) 移出屏幕，只要内容画得比抽屉宽就会溢出到屏幕上：
    侧栏开启动态背景后，GradientBackground 在容器 onLayout 之前用「窗口宽度」当画布宽
    （本机 375 vs 抽屉 262），多出的 113dp 正好画在屏幕左边缘 —— 肉眼看就是
    「侧边栏打开了一半」，等容器测出真实宽度后又缩回去，即「突然收回」。
    显式裁剪后，任何子元素都不可能画到抽屉外面，这条不变量由抽屉自己保证。
  */
  drawer: { position: 'absolute', top: 0, bottom: 0, overflow: 'hidden' },
  // 16dp 宽 × 全屏高，elevation 999 的阴影区同样是全屏级 —— 必须去掉，只留 zIndex。
  edgeHandle: { position: 'absolute', bottom: 0, width: EDGE_WIDTH, zIndex: 999 },
  edgeHandleLeft: { left: 0 },
  edgeHandleRight: { right: 0 },
})

export default DrawerLayoutFixed
