import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import {
  BackHandler,
  Dimensions,
  Modal,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
  type LayoutChangeEvent,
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
import { useWindowSize } from '@/utils/hooks'
import useBottomInset from '@/hooks/useBottomInset'
import { useSettingValue } from '@/store/setting/hook'
import { setSystemBarsVisibility } from '@/utils/nativeModules/utils'
import { setSlideUpPanelTransitioning } from './slideUpPanelTransition'
import { createOverlayKey, useOverlayHost } from './OverlayHost'

export interface AnimatedSlideUpPanelType {
  setVisible: (visible: boolean) => void
}

interface Props {
  children: React.ReactNode
  onHide?: () => void
  onHeightChange?: (height: number) => void
  /**
   * 面板高度。
   * - 传数字 = 固定高度（内容超出会被裁，播放列表这种要塞满屏的用）；
   * - **不传 = 高度随内容自适应**（`maxHeight` 90%），内容多高面板就多高 ——
   *   凡是"手算高度"的地方都应该走这个，算错一点就是最后一行被裁
   *   （2026-11-02 插件安装面板连报三次"底部截断"就是算错 53dp 造成的）。
   */
  height?: number
  /**
   * 不用 RN `Modal`，直接在当前页面里铺一层 `absoluteFill` 覆盖层（2026-11-02）。
   *
   * 为什么需要：Modal 在 Android 上是独立 Dialog，键盘弹出时**不一定跟着 resize**，
   * 面板会停在原来的位置被输入法整个盖住 —— 插件安装面板的 URL 输入就撞上了这个问题
   * （用户：「我在输入时完全是盲输」）。页内覆盖层没有这个毛病：Activity 的
   * `adjustResize` 会把页面高度压小，`bottom: 0` 的面板自然就顶到键盘上方。
   *
   * ⚠️ 只在「覆盖层所在页面本身没有更高层结构（抽屉/Dock）」时用 inline；
   * 否则页内 zIndex 压不住那些层，还是得走 Modal。
   */
  inline?: boolean
  showBackdrop?: boolean
  /**
   * 隐藏时**不卸载 children**（仅 inline + portal 模式生效）。
   *
   * 用途：设置弹窗的二级面板（变速/音量/均衡器…）渲染在设置弹窗的子树里，
   * `parentHide()` 把宿主弹窗隐藏时，默认行为（content = null）会把整个子树卸载，
   * 二级面板跟着被销毁 —— 表现为「点均衡器/音量，二级弹窗瞬间消失」。
   * keepMounted = 隐藏时以 opacity 0 + pointerEvents none 留在 portal 里，子树存活。
   */
  keepMounted?: boolean
}

export const SLIDE_UP_OPEN_DURATION = 240
const CLOSE_DURATION = 180

const PREHEAT_FRAMES = 2
const PREHEAT_FALLBACK_MS = 350

const AnimatedSlideUpPanel = forwardRef<AnimatedSlideUpPanelType, Props>(
  (
    {
      children,
      onHide,
      onHeightChange,
      height,
      inline = false,
      showBackdrop = true,
      keepMounted = false,
    },
    ref,
  ) => {
    const { height: windowHeight } = useWindowSize()
    // 系统导航条高度（原生量）：面板要延伸进这块区域，否则底边会停在它上面
    const bottomInset = useBottomInset()
    const [isVisible, setIsVisible] = useState(false)
    const hideNavigationBar = useSettingValue('common.hideNavigationBar')
    const hideStatusBar = useSettingValue('common.hideStatusBar')

    const hiddenOffset = Math.max(
      1,
      Number.isFinite(windowHeight) && windowHeight > 0
        ? windowHeight
        : Dimensions.get('window').height
    )

    const offset = useSharedValue(hiddenOffset)
    const openedRef = useRef(false)
    const tokenRef = useRef(0)
    const pendingOpenRef = useRef(false)
    const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const overlayHost = useOverlayHost()
    const hostKeyRef = useRef('')
    if (!hostKeyRef.current) hostKeyRef.current = createOverlayKey()

    const clearFallback = useCallback(() => {
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current)
        fallbackTimerRef.current = null
      }
    }, [])

    const finishOpen = useCallback(() => {
      setSlideUpPanelTransitioning(false)
    }, [])

    const finishHide = useCallback(() => {
      setSlideUpPanelTransitioning(false)
      setIsVisible(false)
      onHide?.()
    }, [onHide])

    const startOpenAnimation = useCallback(() => {
      pendingOpenRef.current = false
      clearFallback()
      const token = tokenRef.current
      const handleFinished = (finished: boolean) => {
        if (!finished || !openedRef.current || tokenRef.current !== token) return
        finishOpen()
      }
      offset.value = withTiming(
        0,
        {
          duration: SLIDE_UP_OPEN_DURATION,
          easing: RNEasing.out(RNEasing.cubic),
          reduceMotion: ReduceMotion.Never,
        },
        (finished) => {
          'worklet'
          runOnJS(handleFinished)(finished === true)
        }
      )
    }, [clearFallback, finishOpen, offset])

    const show = useCallback(() => {
      if (openedRef.current) return
      openedRef.current = true
      tokenRef.current += 1
      cancelAnimation(offset)
      setSlideUpPanelTransitioning(true)
      setSystemBarsVisibility(hideNavigationBar, hideStatusBar)
      offset.value = hiddenOffset
      pendingOpenRef.current = true
      setIsVisible(true)
      clearFallback()
      fallbackTimerRef.current = setTimeout(() => {
        fallbackTimerRef.current = null
        if (!pendingOpenRef.current || !openedRef.current) return
        startOpenAnimation()
      }, PREHEAT_FALLBACK_MS)
    }, [clearFallback, hiddenOffset, hideNavigationBar, hideStatusBar, offset, startOpenAnimation])

    const hide = useCallback(() => {
      if (!openedRef.current) return
      openedRef.current = false
      const token = ++tokenRef.current
      cancelAnimation(offset)
      if (pendingOpenRef.current) {
        pendingOpenRef.current = false
        clearFallback()
        setSlideUpPanelTransitioning(false)
        setIsVisible(false)
        onHide?.()
        return
      }
      setSlideUpPanelTransitioning(true)
      const handleFinished = (finished: boolean) => {
        if (!finished || tokenRef.current !== token) return
        finishHide()
      }
      offset.value = withTiming(
        hiddenOffset,
        {
          duration: CLOSE_DURATION,
          easing: RNEasing.in(RNEasing.cubic),
          reduceMotion: ReduceMotion.Never,
        },
        (finished) => {
          'worklet'
          runOnJS(handleFinished)(finished === true)
        }
      )
    }, [clearFallback, finishHide, hiddenOffset, offset, onHide])

    useImperativeHandle(
      ref,
      () => ({
        setVisible(visible) {
          if (visible) show()
          else hide()
        },
      }),
      [hide, show]
    )

    useEffect(() => {
      if (!isVisible) return
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!openedRef.current) return false
        hide()
        return true
      })
      return () => subscription.remove()
    }, [hide, isVisible])

    useEffect(
      () => () => {
        clearFallback()
        cancelAnimation(offset)
        if (openedRef.current || pendingOpenRef.current) {
          openedRef.current = false
          pendingOpenRef.current = false
          setSlideUpPanelTransitioning(false)
        }
      },
      [clearFallback, offset]
    )

    const handlePanelLayout = useCallback(
      (event: LayoutChangeEvent) => {
        onHeightChange?.(event.nativeEvent.layout.height)
        if (!pendingOpenRef.current) return
        let frames = PREHEAT_FRAMES
        const step = () => {
          frames -= 1
          if (frames > 0) {
            requestAnimationFrame(step)
            return
          }
          if (!pendingOpenRef.current || !openedRef.current) return
          startOpenAnimation()
        }
        requestAnimationFrame(step)
      },
      [onHeightChange, startOpenAnimation]
    )

    const panelAnimatedStyle = useAnimatedStyle(
      () => ({ transform: [{ translateY: offset.value }] }),
      []
    )
    const backdropAnimatedStyle = useAnimatedStyle(
      () => ({
        /*
          ⚠️ 2026-11-03 用户：「从下往上打开的弹窗色调不对，和上游不同」。
          上游 `panelBase` 的遮罩是**纯黑 × 0.5**：

            <Animated.View style={[style.mask /* backgroundColor:'#000' *\/, maskAnimated]} />
            const maskAnimated = useAnimatedStyle(() => ({ opacity: snapPoint.value * 0.5 }))

          它只到 0.5。我们这里原来是 `opacity: 1`（完全展开时遮罩是纯黑 100%），
          所以弹窗后面那一整块被压成死黑，看起来比上游暗一大截。
          现在同样收到 0.5。
        */
        opacity:
          interpolate(offset.value, [0, hiddenOffset], [1, 0], Extrapolation.CLAMP) * 0.5,
      }),
      [hiddenOffset]
    )

    const portal = inline && overlayHost != null
    const hiddenButKeepMounted = keepMounted && portal && !isVisible
    const content = isVisible ? (
      <View style={styles.overlay}>
        <TouchableWithoutFeedback onPress={hide}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              showBackdrop && styles.backdrop,
              showBackdrop && backdropAnimatedStyle,
            ]}
          />
        </TouchableWithoutFeedback>
        <Animated.View
          onLayout={handlePanelLayout}
          style={[
            styles.panel,
            /*
              ⚠️ 2026-11-02 用户：「这个 bug 就是小白条区域不被显示」。
              两条路，取决于渲染在哪个窗口：
                · inline（页内）：宿主 Activity 已经是 edge-to-edge
                  （`MainActivity` 有 `setDecorFitsSystemWindows(false)` + 导航条透明），
                  所以 `bottom: 0` 就是**屏幕最底（含小白条区域）**，不需要任何偏移。
                · Modal（独立 Dialog 窗口）：它不吃 Activity 的 edge-to-edge，
                  底边停在导航条上方 —— 用原生量出来的 `bottomInset` 把面板往下探一截，
                  同时给内容补同样的 padding，保证内容不被手势条压住。
            */
            inline ? null : { bottom: -bottomInset, paddingBottom: bottomInset },
            // 不传 height = 随内容自适应（上限 90% 屏高），任何设备/缩放下都不会裁掉最后一行
            height == null ? styles.panelAuto : { height },
            panelAnimatedStyle,
          ]}
        >
          {children}
        </Animated.View>
      </View>
    ) : hiddenButKeepMounted ? (
      /*
        keepMounted：隐藏时以「透明 + 不吃触摸」留在 portal 里。
        目的只有一个 —— 保住 children 的组件树：
        设置弹窗的二级面板（变速/音量/均衡器…）都渲染在它的子树里，
        隐藏即卸载的话，`parentHide()` 之后二级面板会被一起销毁，弹不出来。
      */
      <View style={[styles.overlay, { opacity: 0 }]} pointerEvents="none">
        <View style={[styles.panel, height == null ? styles.panelAuto : { height }]}>
          {children}
        </View>
      </View>
    ) : null

    useEffect(() => {
      if (!portal || !overlayHost) return
      if (content) overlayHost.mount(hostKeyRef.current, content)
      else overlayHost.unmount(hostKeyRef.current)
    })

    useEffect(() => {
      if (!overlayHost) return
      const key = hostKeyRef.current
      return () => overlayHost.unmount(key)
    }, [overlayHost])

    if (content == null) return null

    // inline：页内覆盖层，让 Activity 的 adjustResize 把面板一起顶到键盘上方（见 Props.inline）
    if (inline) return portal ? null : content

    return (
      <Modal
        animationType="none"
        hardwareAccelerated
        onRequestClose={hide}
        statusBarTranslucent
        /*
          ⚠️ 2026-11-02 用户：「播放列表只有一小部分在下面、被强制截断，最底下能看到穿透的文案」。
          根因：Modal 默认**不覆盖系统导航条区域**，面板 `bottom: 0` 只是贴在"Modal 的底"，
          而 Modal 的底在导航条上方 —— 于是屏幕最下面留了一条，露出底下的页面。
          加上 `navigationBarTranslucent` 让 Modal 铺满到屏幕最底。
        */
        navigationBarTranslucent
        transparent
        visible
      >
        {content}
      </Modal>
    )
  }
)

AnimatedSlideUpPanel.displayName = 'AnimatedSlideUpPanel'

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 1,
  },
  /** 自适应高度：只给上限，实际高度由内容决定 */
  panelAuto: { maxHeight: '90%' },
  /*
    ⚠️ 2026-11-03 用户：「完全不要遮罩，一点都不要」。
    原来这里还留着 `#000000` + 动画 opacity（展开时 0.5），现在直接**透明**：
    弹窗后面的页面不被压暗，面板的暗度全靠它自己的底色
    （面板底已提到 `c-popup-background`，≥88% 不透明）。

    保留这个 View 只为承接「点空白处关闭」，不再有任何视觉厚度。
  */
  backdrop: { backgroundColor: 'transparent' },
  // 200：页内渲染时要压过迷你播放器 / Dock（它们最高 60~99），否则面板下半截被盖住
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 200 },
})

export default AnimatedSlideUpPanel
