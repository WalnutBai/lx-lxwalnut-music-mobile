import { memo, useEffect, useRef } from 'react'

import { Pressable, StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import { useTheme } from '@/store/theme/hook'

interface SwitchProps {
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
}

const TRACK_WIDTH = 45
const TRACK_HEIGHT = 26
const THUMB_SIZE = 22
const THUMB_MARGIN = 2

export default memo(({ value, onChange, disabled = false }: SwitchProps) => {
  const theme = useTheme()

  const progress = useSharedValue(value ? 1 : 0)
  const isFirstRef = useRef(true)

  useEffect(() => {
    if (isFirstRef.current) {
      isFirstRef.current = false
      progress.value = value ? 1 : 0
      return
    }
    progress.value = withTiming(value ? 1 : 0, { duration: 180 })
  }, [value, progress])

  const trackStyle = useAnimatedStyle(() => ({ opacity: progress.value }))
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * (TRACK_WIDTH - THUMB_SIZE - THUMB_MARGIN * 2) }],
  }))

  return (
    <Pressable
      onPress={() => {
        if (!disabled) onChange(!value)
      }}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      style={{ opacity: disabled ? 0.4 : 1 }}
      hitSlop={6}
    >
      <View
        style={{
          width: TRACK_WIDTH,
          height: TRACK_HEIGHT,
          borderRadius: TRACK_HEIGHT / 2,
          backgroundColor: theme['c-400'],
          justifyContent: 'center',
        }}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: TRACK_HEIGHT / 2,
              backgroundColor: theme['c-primary'],
            },
            trackStyle,
          ]}
        />
        <Animated.View
          style={[
            {
              width: THUMB_SIZE,
              height: THUMB_SIZE,
              marginLeft: THUMB_MARGIN,
              borderRadius: THUMB_SIZE / 2,
              backgroundColor: '#FFFFFF',
              borderWidth: StyleSheet.hairlineWidth * 2,
              borderColor: 'rgba(0,0,0,0.18)',
            },
            thumbStyle,
          ]}
        />
      </View>
    </Pressable>
  )
})
