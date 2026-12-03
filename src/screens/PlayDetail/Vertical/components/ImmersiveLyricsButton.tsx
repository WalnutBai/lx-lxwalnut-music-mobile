import { useCallback, useContext, useMemo, useRef, useState } from 'react'
import { Animated, PanResponder, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { PlayDetailVisibilityContext } from '../../visibility'

const BUTTON_WIDTH = 76
const BUTTON_HEIGHT = 44
const EDGE_INSET = 10
const HOLD_MS = 360
const TOUCH_SLOP = 8

export default function ImmersiveLyricsButton({ visible, immersive, onToggle }: {
  visible: boolean
  immersive: boolean
  onToggle: () => void
}) {
  const theme = useTheme()
  const pageVisible = useContext(PlayDetailVisibilityContext)
  const [offset] = useState(() => new Animated.ValueXY())
  const position = useRef({ x: 0, y: 0 })
  const bounds = useRef({ width: 0, height: 0 })
  const gesture = useRef<{
    x: number; y: number; pressedAt: number; cancelled: boolean
  } | null>(null)

  const moveTo = useCallback((x: number, y: number) => {
    const width = Math.max(0, bounds.current.width - BUTTON_WIDTH - EDGE_INSET * 2)
    const height = Math.max(0, bounds.current.height - BUTTON_HEIGHT - EDGE_INSET * 2)
    const next = { x: Math.max(-width, Math.min(0, x)), y: Math.max(0, Math.min(height, y)) }
    position.current = next
    offset.setValue(next)
  }, [offset])

  const onLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    bounds.current = nativeEvent.layout
    moveTo(position.current.x, position.current.y)
  }

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: ({ nativeEvent }) => nativeEvent.touches.length === 1,
    onPanResponderGrant: () => {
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
      const start = gesture.current
      gesture.current = null
      if (start && !start.cancelled && performance.now() - start.pressedAt < HOLD_MS &&
        Math.max(Math.abs(dx), Math.abs(dy)) <= TOUCH_SLOP) onToggle()
    },
    onPanResponderTerminate: () => { gesture.current = null },
  }), [moveTo, onToggle])

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {visible && pageVisible && (
        <Animated.View
          {...responder.panHandlers}
          accessible
          accessibilityRole="button"
          accessibilityLabel={immersive ? '退出沉浸模式' : '进入沉浸模式'}
          accessibilityHint="长按可拖动位置"
          accessibilityActions={[{ name: 'activate' }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'activate') onToggle()
          }}
          style={[styles.button, { transform: offset.getTranslateTransform(), backgroundColor: theme['c-content-background'] }]}
        >
          <Text style={[styles.label, { color: theme['c-font'] }]}>{immersive ? '退出沉浸' : '沉浸'}</Text>
        </Animated.View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    top: EDGE_INSET,
    right: EDGE_INSET,
    width: BUTTON_WIDTH,
    height: BUTTON_HEIGHT,
    borderRadius: BUTTON_HEIGHT / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 13 },
})
