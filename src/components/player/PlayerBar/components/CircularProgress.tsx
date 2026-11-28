import { memo, useEffect } from 'react'
import { View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated'
import { useProgress } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

const AnimatedCircle = Animated.createAnimatedComponent(Circle)

interface Props {
  size: number
  strokeWidth?: number
}

const CircularProgress = memo(({ size, strokeWidth = 3 }: Props) => {
  const theme = useTheme()
  const { progress } = useProgress()
  const progressValue = useSharedValue(progress)
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius

  useEffect(() => {
    const isJump = Math.abs(progress - progressValue.value) > 0.05
    progressValue.value = withTiming(progress, {
      duration: isJump ? 200 : 1000,
      easing: Easing.linear,
    })
  }, [progress, progressValue])

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - progressValue.value),
  }))

  return (
    <View style={[styles.container, { width: size, height: size }]} pointerEvents="none">
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={theme['c-primary']}
          strokeWidth={strokeWidth}
          fill="none"
          opacity={0.15}
        />
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={theme['c-primary']}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={circumference}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          animatedProps={animatedProps}
        />
      </Svg>
    </View>
  )
})

const styles = createStyle({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
})

export default CircularProgress
