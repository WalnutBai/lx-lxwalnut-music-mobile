import { memo, useEffect, useRef } from 'react'
import { Animated, Easing, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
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
  const progressAnim = useRef(new Animated.Value(progress)).current
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius

  useEffect(() => {
    const isJump = Math.abs(progress - (progressAnim as any)._value) > 0.05

    Animated.timing(progressAnim, {
      toValue: progress,
      duration: isJump ? 200 : 1000,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start()
  }, [progress, progressAnim])

  const strokeDashoffset = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [circumference, 0],
  })

  return (
    <View style={[styles.container, { width: size, height: size }]} pointerEvents="none">
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* 底层：完整一圈占位底环，始终完整显示 */}
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={theme['c-primary']}
          strokeWidth={strokeWidth}
          fill="none"
          opacity={0.15}
        />
        {/* 上层：动态进度条 */}
        <AnimatedCircle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={theme['c-primary']}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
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
