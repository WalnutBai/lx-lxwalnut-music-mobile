import React, {
  createContext,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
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
  type SharedValue,
} from 'react-native-reanimated'
import { useKeyboard, useWindowSize } from '@/utils/hooks'
import useBottomInset from '@/hooks/useBottomInset'
import { useSettingValue } from '@/store/setting/hook'
import { setSystemBarsVisibility } from '@/utils/nativeModules/utils'
import { setSlideUpPanelTransitioning } from './slideUpPanelTransition'
import { createOverlayKey, useOverlayHost } from './OverlayHost'

export const PANEL_BACKDROP_COLOR = 'rgba(0,0,0,0.5)'

export interface AnimatedSlideUpPanelType {
  setVisible: (visible: boolean) => void
}

export interface PanelDragApi {
  dragY: SharedValue<number>
  onDragEnd: (dy: number) => void
}

export const PanelDragContext = createContext<PanelDragApi | null>(null)

interface Props {
  children: React.ReactNode
  onHide?: () => void
  onHeightChange?: (height: number) => void
  height?: number
  inline?: boolean
  showBackdrop?: boolean
  backdropColor?: string
  keyboardAware?: boolean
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
      backdropColor = PANEL_BACKDROP_COLOR,
      keyboardAware = false,
      keepMounted = false,
    },
    ref
  ) => {
    const { height: windowHeight } = useWindowSize()

    const bottomInset = useBottomInset()
    const { keyboardShown, keyboardHeight } = useKeyboard()
    const keyboardOffset = keyboardAware && keyboardShown ? keyboardHeight : 0
    const [isVisible, setIsVisible] = useState(false)
    const hideNavigationBar = useSettingValue('common.hideNavigationBar')
    const immersiveFullscreen = useSettingValue('common.immersiveFullscreen') ?? true
    const hideStatusBar = useSettingValue('common.hideStatusBar')

    const hiddenOffset = Math.max(
      1,
      Number.isFinite(windowHeight) && windowHeight > 0
        ? windowHeight
        : Dimensions.get('window').height
    )

    const offset = useSharedValue(hiddenOffset)
    const dragY = useSharedValue(0)
    const panelHeightRef = useRef(0)
    const openedRef = useRef(false)
    const tokenRef = useRef(0)
    const pendingOpenRef = useRef(false)
    const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const overlayHost = useOverlayHost()
    const hostKeyRef = useRef('')
    if (!hostKeyRef.current) hostKeyRef.current = createOverlayKey()
    const portal = inline && overlayHost != null
    /**
     * keepMounted + portal: keep the **same** component tree mounted while hidden (see the
     * comment on content below). Such a panel has already been laid out once while hidden, and
     * show() will not fire onLayout again, so laidOutRef decides whether the "wait for layout,
     * then prewarm" path can be skipped.
     */
    const keepAlive = keepMounted && portal
    const laidOutRef = useRef(false)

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
      dragY.value = 0
      onHide?.()
    }, [onHide, dragY])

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
      dragY.value = 0
      setSlideUpPanelTransitioning(true)
      setSystemBarsVisibility(hideNavigationBar, hideStatusBar)
      offset.value = hiddenOffset
      pendingOpenRef.current = true
      setIsVisible(true)
      clearFallback()
      if (keepAlive && laidOutRef.current) {
        // The tree stayed mounted while hidden (keepMounted), so this show produces no new
        // layout and onLayout will not fire. Waiting two frames lets the "visible" commit land
        // on screen before the slide-up starts; starting earlier moves first and paints after,
        // which shows as a jump. This also saves the 350ms fallback timer.
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!pendingOpenRef.current || !openedRef.current) return
            startOpenAnimation()
          })
        })
        return
      }
      fallbackTimerRef.current = setTimeout(() => {
        fallbackTimerRef.current = null
        if (!pendingOpenRef.current || !openedRef.current) return
        startOpenAnimation()
      }, PREHEAT_FALLBACK_MS)
    }, [
      clearFallback,
      hiddenOffset,
      hideNavigationBar,
      hideStatusBar,
      keepAlive,
      offset,
      startOpenAnimation,
    ])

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
        laidOutRef.current = true
        panelHeightRef.current = event.nativeEvent.layout.height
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

    const onDragEnd = useCallback(
      (dy: number) => {
        const measured = height != null && height > 0 ? height : panelHeightRef.current
        const base = measured > 0 ? measured : windowHeight * 0.5
        if (dy >= Math.max(80, base * 0.25)) {
          hide()
          return
        }
        dragY.value = withTiming(0, {
          duration: 200,
          easing: RNEasing.out(RNEasing.cubic),
          reduceMotion: ReduceMotion.System,
        })
      },
      [dragY, height, hide, windowHeight]
    )

    const dragApi = useMemo<PanelDragApi>(() => ({ dragY, onDragEnd }), [dragY, onDragEnd])

    const panelAnimatedStyle = useAnimatedStyle(
      () => ({ transform: [{ translateY: offset.value + dragY.value }] }),
      []
    )
    const backdropAnimatedStyle = useAnimatedStyle(
      () => ({
        opacity:
          interpolate(offset.value + dragY.value, [0, hiddenOffset], [1, 0], Extrapolation.CLAMP) *
          0.5,
      }),
      [hiddenOffset]
    )

    /*
      2026-11-05: the hidden state **must share the same tree** as the visible one. The hidden
      state used to be a different structure (no backdrop / Animated.View / onLayout), so every
      toggle made React unmount and rebuild that subtree: child panels inside it (for example the
      QuickActions sub-panel in playback settings, or the sleep-timer dialog) received fresh
      instances with reset internal state, which looked like "the sub-panel closes itself right
      after opening". Now hiding only flips pointerEvents / opacity; the tree keeps its hierarchy
      and node types, and the single structural difference is backdrop rendered as null, which
      does not trigger a rebuild because its position is unchanged.
    */
    const hiddenButKeepMounted = keepAlive && !isVisible
    const content =
      isVisible || hiddenButKeepMounted ? (
        <View
          style={[styles.overlay, hiddenButKeepMounted && styles.overlayInert]}
          pointerEvents={hiddenButKeepMounted ? 'none' : 'auto'}
        >
          {isVisible ? (
            <TouchableWithoutFeedback onPress={hide}>
              <Animated.View
                style={[
                  StyleSheet.absoluteFill,
                  showBackdrop && styles.backdrop,
                  showBackdrop && backdropColor !== 'transparent'
                    ? { backgroundColor: backdropColor }
                    : null,
                  showBackdrop && backdropAnimatedStyle,
                ]}
              />
            </TouchableWithoutFeedback>
          ) : null}
          <Animated.View
            onLayout={handlePanelLayout}
            style={[
              styles.panel,
              inline
                ? { bottom: keyboardOffset }
                : { bottom: -bottomInset + keyboardOffset, paddingBottom: bottomInset },

              height == null ? styles.panelAuto : { height },
              panelAnimatedStyle,
            ]}
          >
            <PanelDragContext.Provider value={dragApi}>{children}</PanelDragContext.Provider>
          </Animated.View>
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

    if (inline) return portal ? null : content

    return (
      <Modal
        animationType="none"
        hardwareAccelerated
        onRequestClose={hide}
        statusBarTranslucent={immersiveFullscreen}
        navigationBarTranslucent={immersiveFullscreen}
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

  panelAuto: { maxHeight: '90%' },
  backdrop: { backgroundColor: 'transparent' },

  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 200 },
  // Hidden state of keepMounted: the tree stays, but draws nothing and takes no touches
  // (the panel itself has already been moved off screen by translateY).
  overlayInert: { opacity: 0 },
})

export default AnimatedSlideUpPanel
