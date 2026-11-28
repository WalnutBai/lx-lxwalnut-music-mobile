import { memo, useMemo } from 'react'
import { View, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated'
import { setSpText } from '@/utils/pixelRatio'
import { getCurrentPositionMsShared } from '@/core/player/lyricClock'

type LyricAlign = 'left' | 'center' | 'right'

const getFlexAlign = (align?: LyricAlign): 'flex-start' | 'center' | 'flex-end' => {
  if (align === 'left') return 'flex-start'
  if (align === 'right') return 'flex-end'
  return 'center'
}

const INTERLUDE_MIN_DURATION_MS = 4000
const INTERLUDE_TARGET_BREATHE_MS = 1500

export const isBreathingInterlude = (startTimeMs: number, endTimeMs: number) =>
  startTimeMs > 0 && endTimeMs > startTimeMs && endTimeMs - startTimeMs >= INTERLUDE_MIN_DURATION_MS

function clamp(min: number, current: number, max: number) {
  'worklet'
  return Math.max(min, Math.min(current, max))
}

function easeInOutBack(x: number) {
  'worklet'
  const c1 = 1.70158
  const c2 = c1 * 1.525
  return x < 0.5
    ? ((2 * x) ** 2 * ((c2 + 1) * 2 * x - c2)) / 2
    : ((2 * x - 2) ** 2 * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2
}

function easeOutExpo(x: number) {
  'worklet'
  return x === 1 ? 1 : 1 - 2 ** (-10 * x)
}

function getDotOpacity(elapsed: number, duration: number, delay: number, globalOpacity: number) {
  'worklet'
  const dotsDuration = Math.max(1, duration - 750)
  return clamp(
    0,
    globalOpacity * clamp(0.25, (((elapsed - delay) * 3) / dotsDuration) * 0.75, 1),
    1
  )
}

export default memo(function InterludeDots({
  startTimeMs,
  endTimeMs,
  color,
  fontSize,
  lineHeight,
  align,
}: {
  startTimeMs: number
  endTimeMs: number
  color: string
  fontSize: number
  lineHeight?: number
  align?: LyricAlign
}) {
  const duration = Math.max(1, endTimeMs - startTimeMs)
  const positionMs = useMemo(() => getCurrentPositionMsShared(), [])
  const px = setSpText(fontSize)
  const placeholderHeight = lineHeight ?? px * 1.3

  const elapsed = useDerivedValue(() => {
    'worklet'
    const value = positionMs.value - startTimeMs
    return value < 0 || value > duration ? -1 : value
  }, [startTimeMs, duration])

  const motion = useDerivedValue(() => {
    'worklet'
    const current = elapsed.value
    if (current < 0) return 0
    const breatheDuration = duration / Math.ceil(duration / INTERLUDE_TARGET_BREATHE_MS)
    let scale = Math.sin(1.5 * Math.PI - (current / breatheDuration) * 2) / 20 + 1
    if (current < 2000) scale *= easeOutExpo(current / 2000)
    const remaining = duration - current
    if (remaining < 750) scale *= 1 - easeInOutBack((750 - remaining) / 750 / 2)
    return Math.max(0, scale) * 0.7
  }, [duration, elapsed])

  const globalOpacity = useDerivedValue(() => {
    'worklet'
    const current = elapsed.value
    if (current < 0) return 0
    let opacity = 1
    if (current < 500) opacity = 0
    else if (current < 1000) opacity = (current - 500) / 500
    const remaining = duration - current
    if (remaining < 375) opacity *= clamp(0, remaining / 375, 1)
    return opacity
  }, [duration, elapsed])

  const dotSize = px * 0.5
  const gap = px * 0.25
  const horizontalPadding = px * 0.75
  const rowWidth = dotSize * 3 + gap * 2 + horizontalPadding * 2

  const rowStyle = useAnimatedStyle(() => {
    'worklet'
    const scale = motion.value
    const translateX =
      align === 'left'
        ? (rowWidth * (scale - 1)) / 2
        : align === 'right'
          ? (rowWidth * (1 - scale)) / 2
          : 0
    return { transform: [{ scale }, { translateX }] }
  }, [align, rowWidth])

  const dotDelay = Math.max(1, duration - 750) / 3
  const dot0Style = useAnimatedStyle(() => {
    'worklet'
    return { opacity: getDotOpacity(elapsed.value, duration, 0, globalOpacity.value) }
  }, [duration])
  const dot1Style = useAnimatedStyle(() => {
    'worklet'
    return { opacity: getDotOpacity(elapsed.value, duration, dotDelay, globalOpacity.value) }
  }, [duration, dotDelay])
  const dot2Style = useAnimatedStyle(() => {
    'worklet'
    return { opacity: getDotOpacity(elapsed.value, duration, dotDelay * 2, globalOpacity.value) }
  }, [duration, dotDelay])

  const dotBase: ViewStyle = {
    width: dotSize,
    height: dotSize,
    borderRadius: dotSize / 2,
    backgroundColor: color,
  }

  return (
    <View
      style={{
        height: placeholderHeight,
        justifyContent: 'center',
        alignItems: getFlexAlign(align),
      }}
    >
      <Animated.View
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            columnGap: gap,
            paddingHorizontal: horizontalPadding,
          },
          rowStyle,
        ]}
      >
        <Animated.View style={[dotBase, dot0Style]} />
        <Animated.View style={[dotBase, dot1Style]} />
        <Animated.View style={[dotBase, dot2Style]} />
      </Animated.View>
    </View>
  )
})
