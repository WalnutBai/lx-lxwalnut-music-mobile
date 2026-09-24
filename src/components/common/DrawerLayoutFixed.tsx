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

// 从容的减速观感（旧版原生抽屉 Scroller 约 250ms Decelerate；略拉长更优雅）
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

    // ── 动画期 GPU 纹理缓存（hardware layer）──
    // 抽屉每帧平移时，若走普通路径，整棵 DrawerNav 子树的绘制指令每帧都要往帧缓冲重放一遍，
    // RenderThread 成本随内容树大小线性涨 —— 这就是展开掉帧的来源（elevation 归零后仍卡）。
    // 挂上 hardware layer 后，RenderThread 只在开头光栅化一次抽屉成 GPU 纹理，
    // 之后每帧动画仅做纹理搬运（blit），UI/Render 线程成本近似归零。
    // ⚠️ 动画/拖拽一结束必须摘掉：layer 常驻会让抽屉内 ScrollView 滚动的每一帧都重建纹理，反而更卡。
    const [layered, setLayered] = useState(false)
    const beginLayer = useCallback(() => setLayered(true), [])
    const endLayer = useCallback(() => setLayered(false), [])

    // ── 触摸层直控（原生属性，不经 React 状态）──
    // 触摸层必须与「抽屉完全打开/完全闭合」同步：完全打开后 backdrop/抽屉收触摸，闭合后不挡下层。
    // ❌ 不能走 React state：置位挂在动画完成回调上，动画一旦被打断（finished=false）回调不执行，
    //    触摸层就永远停在 none —— 表现为抽屉开着但整层穿透（点击落到下层还能交互）。
    // ✅ setNativeProps 直接改原生属性，同一 JS tick 生效，无 commit 竞态；JSX 里固定 'none'
    //    常量使 React 永不覆写该属性，原生值由这里独占。
    const overlayRef = useRef<View>(null)
    const setOverlayTouch = useCallback((touchable: boolean) => {
      drawerLog('触摸', `overlay -> ${touchable ? 'auto' : 'none'}`)
      overlayRef.current?.setNativeProps({ pointerEvents: touchable ? 'auto' : 'none' })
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
          if (finished && transitionRef.current === token) {
            onFinished?.()
          } else if (!finished) {
            // 打断 = 完成回调不会执行 —— 触摸层/硬件层的收尾全部依赖完成回调，必须留痕
            drawerLog('动画', '过渡被打断 finished=false', { toValue, token })
          }
        })
      },
      [offset]
    )

    const closeDrawer = useCallback(() => {
      if (drawerLockMode === 'locked-open' || !openRef.current) return
      openRef.current = false
      const token = ++transitionRef.current
      offset.stopAnimation()
      drawerLog('关闭', '执行关闭过渡', { drawerWidth, duration: CLOSE_DURATION })
      beginLayer()
      startFrameSampling()
      // 同打开：纹理构建放进静止帧，不与动画首帧叠加
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (transitionRef.current !== token || openRef.current) return
          animateTo(hiddenOffset, CLOSE_DURATION, token, () => {
            if (transitionRef.current !== token || openRef.current) return
            offset.setValue(hiddenOffset)
            onDrawerClose?.()
            stopFrameSampling('关闭', CLOSE_DURATION)
            endLayer()
            setOverlayTouch(false)
          })
        })
      )
    }, [
      animateTo,
      beginLayer,
      drawerLockMode,
      endLayer,
      hiddenOffset,
      offset,
      onDrawerClose,
      setOverlayTouch,
    ])

    const openDrawer = useCallback(() => {
      if (drawerLockMode === 'locked-closed' || openRef.current) return
      openRef.current = true
      const token = ++transitionRef.current
      offset.stopAnimation()
      offset.setValue(hiddenOffset)
      drawerLog('打开', '执行打开过渡', {
        drawerWidth,
        duration: OPEN_DURATION,
        // 抽屉平移期间，底下每存在一层真高斯模糊，就要多付一遍「全区域重新模糊」的成本。
        // 这里把当前还活着的模糊层列出来 —— 用来确认设置开关是否真的把那一层关掉了。
        活跃真高斯层: getActiveGaussianLayers(),
      })
      beginLayer()
      startFrameSampling()
      // 挂 layer 后延迟两帧再启动动画：让 content 纹理在静止帧构建完成，
      // 避免纹理构建与动画首帧叠加成一帧大间隔（实测日志中的 25~29ms 即此）
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (transitionRef.current !== token || !openRef.current) return
          animateTo(0, OPEN_DURATION, token, () => {
            if (transitionRef.current !== token || !openRef.current) return
            stopFrameSampling('打开', OPEN_DURATION)
            endLayer()
            setOverlayTouch(true)
          })
        })
      )
    }, [
      animateTo,
      beginLayer,
      drawerLockMode,
      endLayer,
      hiddenOffset,
      offset,
      setOverlayTouch,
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
      if (typeof liveOffset === 'number' && liveOffset !== hiddenOffset && !openRef.current) {
        drawerLog('几何', `几何变化后重同步偏移 ${liveOffset} => ${hiddenOffset}（绘制前，不应被肉眼看到）`, {
          drawerWidth,
          direction: drawerPosition,
        })
      }
      offset.stopAnimation()
      if (!openRef.current) offset.setValue(hiddenOffset)
    }, [drawerPosition, drawerWidth, hiddenOffset, offset])

    const settleAfterGesture = useCallback(
      (shouldClose: boolean) => {
        if (shouldClose) {
          closeDrawer()
          return
        }
        const token = ++transitionRef.current
        offset.stopAnimation()
        beginLayer()
        animateTo(0, OPEN_DURATION, token, () => {
          if (transitionRef.current !== token) return
          endLayer()
          setOverlayTouch(true)
        })
      },
      [animateTo, beginLayer, closeDrawer, endLayer, offset, setOverlayTouch]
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
      if (drawerLockMode === 'locked-closed' || openRef.current) return
      transitionRef.current++
      openRef.current = true
      gestureStartRef.current = hiddenOffset
      offset.stopAnimation()
      offset.setValue(hiddenOffset)
      beginLayer()
    }, [beginLayer, drawerLockMode, hiddenOffset, offset])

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
            offset.stopAnimation((value) => {
              gestureStartRef.current = value
            })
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
      [beginLayer, drawerPosition, drawerWidth, offset, settleAfterGesture, updateDraggedOffset]
    )

    const backdropOpacity = offset.interpolate({
      inputRange: drawerPosition === 'left' ? [hiddenOffset, 0] : [0, hiddenOffset],
      outputRange: drawerPosition === 'left' ? [0, 0.45] : [0.45, 0],
      extrapolate: 'clamp',
    })

    return (
      <View style={styles.host}>
        {/*
          ⚠️ 故意不给 children 挂 hardware layer：
          全屏纹理要在动画启动帧构建（~25ms），与 300ms 减速曲线最快段叠加 = 「顿一下再猛弹」；
          且 backdrop alpha 每帧变化会让这层纹理的收益缩水。Home 内容的重放交给 GPU 直接扛，
          只保留抽屉纹理（见 layered）——它的构建面积只有抽屉条大小，首帧几乎无感。
          若低端机上出现整程均匀掉帧，再考虑恢复 content 纹理并推迟三帧启动。
        */}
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
        {/* 触摸层由 setNativeProps 直控（见 setOverlayTouch 注释），JSX 固定 'none' 仅作初始值 */}
        <View ref={overlayRef} pointerEvents="none" style={styles.overlay}>
          <TouchableWithoutFeedback onPress={closeDrawer}>
            <Animated.View
              style={[StyleSheet.absoluteFillObject, styles.backdrop, { opacity: backdropOpacity }]}
            />
          </TouchableWithoutFeedback>
          <Animated.View
            {...drawerPanResponder.panHandlers}
            renderToHardwareTextureAndroid={layered}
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
