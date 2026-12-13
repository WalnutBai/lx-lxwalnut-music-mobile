import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { PanResponder, StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  label: string
  en?: string
  valueText?: string
  value: number
  minimumValue: number
  maximumValue: number
  step?: number
  ticks?: string[]
  onChange: (value: number) => void
  onSlidingStart?: () => void
  onSlidingComplete?: (value: number) => void
}

const RAIL_H = 12
const KNOB = 10

export default memo(
  ({
    label,
    en,
    valueText,
    value,
    minimumValue,
    maximumValue,
    step = 1,
    ticks,
    onChange,
    onSlidingStart,
    onSlidingComplete,
  }: Props) => {
    const { ak, s } = useAk()
    const [width, setWidth] = useState(0)
    const progress = useSharedValue(0)
    const trackWidth = useSharedValue(0)
    const knobSize = s(KNOB)
    const live = useRef({
      width: 0,
      min: minimumValue,
      max: maximumValue,
      step,
      onChange,
      onSlidingStart,
      onSlidingComplete,
    })

    live.current = {
      width,
      min: minimumValue,
      max: maximumValue,
      step,
      onChange,
      onSlidingStart,
      onSlidingComplete,
    }

    const toValue = (x: number) => {
      const { width: w, min, max, step: st } = live.current
      if (w <= 0) return min
      const ratio = Math.min(1, Math.max(0, x / w))
      const raw = min + ratio * (max - min)
      const rounded = Math.round((raw - min) / st) * st + min
      return Math.min(max, Math.max(min, rounded))
    }

    const toProgress = (next: number) => {
      const span = maximumValue - minimumValue
      if (span <= 0) return 0
      return Math.min(1, Math.max(0, (next - minimumValue) / span))
    }

    useEffect(() => {
      progress.value = withTiming(toProgress(value), {
        duration: 120,
        reduceMotion: ReduceMotion.System,
      })
    }, [value, minimumValue, maximumValue, progress])

    const pan = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onMoveShouldSetPanResponder: () => true,
          onPanResponderGrant: (event) => {
            live.current.onSlidingStart?.()
            const next = toValue(event.nativeEvent.locationX)
            progress.value = toProgress(next)
            live.current.onChange(next)
          },
          onPanResponderMove: (event) => {
            const next = toValue(event.nativeEvent.locationX)
            progress.value = toProgress(next)
            live.current.onChange(next)
          },
          onPanResponderRelease: (event) => {
            const next = toValue(event.nativeEvent.locationX)
            progress.value = toProgress(next)
            live.current.onChange(next)
            live.current.onSlidingComplete?.(next)
          },
          onPanResponderTerminate: () => {
            live.current.onSlidingComplete?.(toValue(progress.value * live.current.width))
          },
        }),
      []
    )

    const fillStyle = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }))
    const knobStyle = useAnimatedStyle(() => {
      const travel = Math.max(0, trackWidth.value - knobSize)
      return { transform: [{ translateX: progress.value * travel }] }
    })

    const handleLayout = (event: LayoutChangeEvent) => {
      const next = event.nativeEvent.layout.width
      setWidth(next)
      trackWidth.value = next
      live.current.width = next
    }

    return (
      <View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(7) }}>
          <Text
            size={13}
            color={ak.fg}
            numberOfLines={2}
            style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, fontWeight: '500' }}
          >
            {label}
          </Text>
          {en ? (
            <Text
              size={8}
              color={ak.fgSubtle}
              numberOfLines={1}
              style={{
                flexShrink: 0,
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8) * 0.14,
                textTransform: 'uppercase',
              }}
            >
              {en}
            </Text>
          ) : null}
          {valueText ? (
            <Text
              size={11}
              color={ak.accent}
              numberOfLines={1}
              style={{
                flexShrink: 0,
                fontFamily: 'monospace',
                fontWeight: '700',
                minWidth: s(40),
                textAlign: 'right',
              }}
            >
              {valueText}
            </Text>
          ) : null}
        </View>
        <View
          onLayout={handleLayout}
          {...pan.panHandlers}
          style={{ height: s(RAIL_H), justifyContent: 'center', marginTop: s(6) }}
          accessibilityRole="adjustable"
          accessibilityLabel={label}
        >
          <View style={{ height: 2, backgroundColor: ak.border }} />
          <Animated.View
            style={[
              { position: 'absolute', left: 0, height: 2, backgroundColor: ak.accent },
              fillStyle,
            ]}
          />
          <Animated.View
            style={[
              {
                position: 'absolute',
                top: s((RAIL_H - KNOB) / 2),
                width: s(KNOB),
                height: s(KNOB),
                marginLeft: -s(KNOB) / 2,
                borderRadius: 0,
                backgroundColor: ak.accent,
              },
              knobStyle,
            ]}
          />
        </View>
        {ticks && ticks.length > 0 ? (
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              marginTop: s(2),
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: ak.borderSubtle,
              paddingTop: s(3),
            }}
          >
            {ticks.map((tick) => (
              <Text key={tick} size={8} color={ak.fgSubtle} style={{ fontFamily: 'monospace' }}>
                {tick}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    )
  }
)
