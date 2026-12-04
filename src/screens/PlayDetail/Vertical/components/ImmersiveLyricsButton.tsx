import { type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  PanResponder,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { PlayDetailVisibilityContext } from '../../visibility'
import {
  createAutoHideTimer,
  isTapGesture,
  IMMERSIVE_EXIT_HIDE_DELAY_MS,
  type TouchPoint,
} from './immersiveAutoHide'

const BUTTON_WIDTH = 76
const BUTTON_HEIGHT = 44
const EDGE_INSET = 10
const HOLD_MS = 360
const TOUCH_SLOP = 8

export default function ImmersiveLyricsButton({ visible, immersive, onToggle, children }: {
  visible: boolean
  immersive: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const topInset = immersive ? statusBarHeight : 0
  const pageVisible = useContext(PlayDetailVisibilityContext)
  const [offset] = useState(() => new Animated.ValueXY())
  const [fade] = useState(() => new Animated.Value(1))
  // 沉浸态下退出按钮是否处于显示中（进入按钮不受自动隐藏影响，恒显示）
  const [exitShown, setExitShown] = useState(true)
  const position = useRef({ x: 0, y: 0 })
  const bounds = useRef({ width: 0, height: 0 })
  const gesture = useRef<{
    x: number; y: number; pressedAt: number; cancelled: boolean
  } | null>(null)
  const tapStart = useRef<TouchPoint | null>(null)
  const buttonVisible = visible && pageVisible
  const shouldAutoHide = buttonVisible && immersive

  const autoHide = useMemo(
    () => createAutoHideTimer(IMMERSIVE_EXIT_HIDE_DELAY_MS, () => setExitShown(false)),
    []
  )

  useEffect(() => {
    setExitShown(true)
    if (!shouldAutoHide) return
    autoHide.poke()
    return autoHide.clear
  }, [shouldAutoHide, autoHide])

  const presented = !immersive || exitShown
  useEffect(() => {
    const animation = Animated.timing(fade, {
      toValue: presented ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    })
    animation.start()
    return () => animation.stop()
  }, [presented, fade])

  const moveTo = useCallback((x: number, y: number) => {
    const width = Math.max(0, bounds.current.width - BUTTON_WIDTH - EDGE_INSET * 2)
    const height = Math.max(0, bounds.current.height - topInset - BUTTON_HEIGHT - EDGE_INSET * 2)
    const next = { x: Math.max(-width, Math.min(0, x)), y: Math.max(0, Math.min(height, y)) }
    position.current = next
    offset.setValue(next)
  }, [offset, topInset])

  const onLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    bounds.current = nativeEvent.layout
    moveTo(position.current.x, position.current.y)
  }

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: ({ nativeEvent }) => nativeEvent.touches.length === 1,
    onPanResponderGrant: () => {
      autoHide.clear()
      gesture.current = { ...position.current, pressedAt: performance.now(), cancelled: false }
    },
    onPanResponderMove: (_, { dx, dy, numberActiveTouches }) => {
      const start = gesture.current
      if (!start || start.cancelled) return
      if (numberActiveTouches > 1 || performance.now() - start.pressedAt < HOLD_MS) {
        start.cancelled = numberActiveTouches > 1 || Math.max(Math.abs(dx), Math.abs(dy)) > TOUCH_SLOP
        return
      }
      moveTo(start.x + dx, start.y + dy)
    },
    onPanResponderRelease: (_, { dx, dy }) => {
      if (shouldAutoHide) autoHide.poke()
      const start = gesture.current
      gesture.current = null
      if (start && !start.cancelled && performance.now() - start.pressedAt < HOLD_MS &&
        Math.max(Math.abs(dx), Math.abs(dy)) <= TOUCH_SLOP) onToggle()
    },
    onPanResponderTerminate: () => {
      gesture.current = null
      if (shouldAutoHide) autoHide.poke()
    },
  }), [moveTo, onToggle, autoHide, shouldAutoHide])

  // Observe touches on the pager's parent, so its native children still receive the gesture.
  const onRevealTouchStart = ({ nativeEvent }: GestureResponderEvent) => {
    tapStart.current = nativeEvent.touches.length === 1
      ? { x: nativeEvent.pageX, y: nativeEvent.pageY, time: performance.now() }
      : null
  }
  const onRevealTouchMove = ({ nativeEvent }: GestureResponderEvent) => {
    const start = tapStart.current
    if (start && (nativeEvent.touches.length !== 1 ||
      !isTapGesture(start, { x: nativeEvent.pageX, y: nativeEvent.pageY, time: performance.now() }))) {
      tapStart.current = null
    }
  }
  const onRevealTouchEnd = ({ nativeEvent }: GestureResponderEvent) => {
    const start = tapStart.current
    tapStart.current = null
    if (!start) return
    if (isTapGesture(start, { x: nativeEvent.pageX, y: nativeEvent.pageY, time: performance.now() })) {
      setExitShown(true)
      autoHide.poke()
    }
  }
  const onRevealTouchCancel = () => {
    tapStart.current = null
  }

  const isDark = theme.isDark
  const canReveal = shouldAutoHide && !exitShown

  return (
    <View
      style={styles.area}
      onLayout={onLayout}
      onTouchStart={canReveal ? onRevealTouchStart : undefined}
      onTouchMove={canReveal ? onRevealTouchMove : undefined}
      onTouchEnd={canReveal ? onRevealTouchEnd : undefined}
      onTouchCancel={canReveal ? onRevealTouchCancel : undefined}
    >
      {children}
      {buttonVisible && (
        <Animated.View
          {...responder.panHandlers}
          pointerEvents={presented ? 'auto' : 'none'}
          accessible
          accessibilityRole="button"
          accessibilityLabel={immersive ? '退出沉浸模式' : '进入沉浸模式'}
          accessibilityHint="长按可拖动位置"
          accessibilityActions={[{ name: 'activate' }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'activate') onToggle()
          }}
          style={[
            styles.button,
            {
              top: topInset + EDGE_INSET,
              transform: offset.getTranslateTransform(),
              opacity: fade,
              borderColor: isDark ? 'rgba(255, 255, 255, 0.28)' : 'rgba(0, 0, 0, 0.10)',
              backgroundColor: isDark ? 'rgba(18, 18, 22, 0.30)' : 'rgba(255, 255, 255, 0.30)',
            },
          ]}
        >
          <Text style={[styles.label, { color: theme['c-font'] }]}>{immersive ? '退出沉浸' : '沉浸'}</Text>
        </Animated.View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  area: { flex: 1 },
  button: {
    position: 'absolute',
    right: EDGE_INSET,
    width: BUTTON_WIDTH,
    height: BUTTON_HEIGHT,
    borderRadius: BUTTON_HEIGHT / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  label: { fontSize: 13 },
})
