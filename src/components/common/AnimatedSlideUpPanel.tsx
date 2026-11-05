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
  height?: number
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
  backdrop: { backgroundColor: 'transparent' },
  // 200：页内渲染时要压过迷你播放器 / Dock（它们最高 60~99），否则面板下半截被盖住
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 200 },
})

export default AnimatedSlideUpPanel
