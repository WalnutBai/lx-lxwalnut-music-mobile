import { memo, useEffect, useRef } from 'react'

import { Animated, Pressable, StyleSheet, View } from 'react-native'

import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'

export interface SwitchProps {
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
}

const TRACK_WIDTH = 51
const TRACK_HEIGHT = 31
const THUMB_SIZE = 27
const THUMB_MARGIN = 2

export default memo(({ value, onChange, disabled = false }: SwitchProps) => {
  const theme = useTheme()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  const trackWidth = s(TRACK_WIDTH)
  const trackHeight = s(TRACK_HEIGHT)
  const thumbSize = s(THUMB_SIZE)
  const thumbMargin = s(THUMB_MARGIN)

  const anim = useRef(new Animated.Value(value ? 1 : 0)).current
  const isFirstRef = useRef(true)

  useEffect(() => {
    if (isFirstRef.current) {
      isFirstRef.current = false
      anim.setValue(value ? 1 : 0)
      return
    }
    Animated.timing(anim, {
      toValue: value ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start()
  }, [value, anim])

  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, trackWidth - thumbSize - thumbMargin * 2],
  })

  return (
    <Pressable
      onPress={() => {
        if (!disabled) onChange(!value)
      }}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      style={{ opacity: disabled ? 0.4 : 1 }}
      hitSlop={s(6)}
    >
      <View
        style={{
          width: trackWidth,
          height: trackHeight,
          borderRadius: trackHeight / 2,
          backgroundColor: theme['c-400'],
          justifyContent: 'center',
        }}
      >
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: trackHeight / 2,
              backgroundColor: theme['c-primary'],
              opacity: anim,
            },
          ]}
        />
        <Animated.View
          style={{
            width: thumbSize,
            height: thumbSize,
            marginLeft: thumbMargin,
            borderRadius: thumbSize / 2,
            backgroundColor: '#FFFFFF',
            borderWidth: StyleSheet.hairlineWidth * 2,
            borderColor: 'rgba(0,0,0,0.18)',
            shadowColor: '#000000',
            shadowOpacity: 0.22,
            shadowRadius: 2,
            shadowOffset: { width: 0, height: 1 },
            elevation: 2,
            transform: [{ translateX }],
          }}
        />
      </View>
    </Pressable>
  )
})
