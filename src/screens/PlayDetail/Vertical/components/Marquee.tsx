import React, { memo, useEffect, useRef, useState } from 'react'
import { View, StyleSheet } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Text, { type TextProps } from '@/components/common/Text'

interface MarqueeProps extends TextProps {
  children: React.ReactNode
}

const GAP = 50
const SPEED = 35

export default memo(({ children, style, ...props }: MarqueeProps) => {
  const containerWidth = useRef(0)
  const textWidth = useRef(0)
  const [isAnimating, setAnimating] = useState(false)
  const progress = useSharedValue(0)

  useEffect(() => {
    if (textWidth.current <= containerWidth.current) {
      setAnimating(false)
      cancelAnimation(progress)
      progress.value = 0
      return
    }
    setAnimating(true)
  }, [children, progress])

  useEffect(() => {
    if (!isAnimating) return

    const total = textWidth.current + GAP
    progress.value = 0
    progress.value = withRepeat(
      withSequence(
        withTiming(1, { duration: total * SPEED, easing: Easing.linear }),
        withTiming(0, { duration: 0 })
      ),
      -1
    )
    return () => {
      cancelAnimation(progress)
    }
  }, [isAnimating, progress, textWidth.current])

  const offset = textWidth.current + GAP
  const marqueeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -progress.value * offset }],
  }))

  return (
    <View
      style={styles.container}
      onLayout={(e) => {
        const newWidth = e.nativeEvent.layout.width
        if (newWidth === containerWidth.current) return
        containerWidth.current = newWidth
        if (textWidth.current > containerWidth.current) {
          setAnimating(true)
        } else {
          setAnimating(false)
        }
      }}
    >
      <Animated.View style={[styles.marqueeWrapper, marqueeStyle]}>
        <Text
          {...props}
          style={style}
          numberOfLines={1}
          onLayout={(e) => {
            const newWidth = e.nativeEvent.layout.width
            if (newWidth === textWidth.current) return
            textWidth.current = newWidth
            if (textWidth.current > containerWidth.current) {
              setAnimating(true)
            } else {
              setAnimating(false)
            }
          }}
        >
          {children}
        </Text>
        {isAnimating && (
          <Text {...props} style={[style, { paddingLeft: GAP }]}>
            {children}
          </Text>
        )}
      </Animated.View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    justifyContent: 'center',
    flex: 1,
  },
  marqueeWrapper: {
    flexDirection: 'row',
    width: '1000%',
  },
})
