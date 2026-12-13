import { memo, useEffect, useRef } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import { useAk } from './useAk'

export interface AkSwitchProps {
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  size?: 'md' | 'sm'
}

const METRICS = {
  md: { trackW: 40, trackH: 22, knob: 16, pad: 3 },
  sm: { trackW: 32, trackH: 18, knob: 13, pad: 3 },
} as const

export default memo(({ value, onChange, disabled = false, size = 'md' }: AkSwitchProps) => {
  const { ak, s } = useAk()
  const metrics = METRICS[size]

  const trackW = s(metrics.trackW)
  const trackH = s(metrics.trackH)
  const knob = s(metrics.knob)
  const pad = s(metrics.pad)
  const travel = trackW - knob - pad * 2
  const progress = useSharedValue(value ? 1 : 0)
  const isFirst = useRef(true)

  useEffect(() => {
    if (isFirst.current) {
      isFirst.current = false
      progress.value = value ? 1 : 0
      return
    }
    progress.value = withTiming(value ? 1 : 0, {
      duration: 150,
      reduceMotion: ReduceMotion.System,
    })
  }, [value, progress])

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * travel }],
  }))

  return (
    <Pressable
      onPress={() => {
        if (disabled) return
        onChange(!value)
      }}
      disabled={disabled}
      hitSlop={s(8)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      style={{ opacity: disabled ? 0.45 : 1 }}
    >
      <View
        style={{
          width: trackW,
          height: trackH,
          borderRadius: trackH / 2,
          backgroundColor: value ? ak.accent : ak.switchOff,
          justifyContent: 'center',
        }}
      >
        <Animated.View
          style={[
            {
              width: knob,
              height: knob,
              marginLeft: pad,
              borderRadius: knob / 2,
              backgroundColor: '#ffffff',
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: 'rgba(0, 0, 0, 0.30)',
            },
            knobStyle,
          ]}
        />
      </View>
    </Pressable>
  )
})
