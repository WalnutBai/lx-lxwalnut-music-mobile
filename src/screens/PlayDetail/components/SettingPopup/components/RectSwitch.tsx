import { memo } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import { useTheme } from '@/store/theme/hook'

interface Props {
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  accessibilityLabel?: string
}

const W = 40
const H = 22
const KNOB = 16

export default memo(({ value, onChange, disabled = false, accessibilityLabel }: Props) => {
  const theme = useTheme()
  const progress = useSharedValue(value ? 1 : 0)

  progress.value = withTiming(value ? 1 : 0, { duration: 150 })

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * (W - KNOB - 6) }],
  }))

  return (
    <Pressable
      onPress={() => {
        if (disabled) return
        onChange(!value)
      }}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.track,
        {
          backgroundColor: value ? theme['c-primary'] : theme['c-border-background'],
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Animated.View style={[styles.knob, knobStyle]} />
    </Pressable>
  )
})

const styles = StyleSheet.create({
  track: {
    width: W,
    height: H,
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  knob: {
    width: KNOB,
    height: KNOB,
    backgroundColor: '#ffffff',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.3)',
  },
})
