import { memo, useEffect, useRef } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  accessibilityLabel?: string
}

const TRACK_W = 40
const TRACK_H = 22
const KNOB = 16
const PAD = 3

export default memo(({ value, onChange, disabled = false, accessibilityLabel }: Props) => {
  const { ak, s } = useAk()
  const trackW = s(TRACK_W)
  const trackH = s(TRACK_H)
  const knob = s(KNOB)
  const pad = s(PAD)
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
      accessibilityLabel={accessibilityLabel}
      style={{ opacity: disabled ? 0.45 : 1 }}
    >
      <View
        style={{
          width: trackW,
          height: trackH,
          borderRadius: 0,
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
              borderRadius: 0,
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
