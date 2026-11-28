import { memo, useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useProgress } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

const MiniProgressBar = ({ inset = 0 }: { inset?: number }) => {
  const theme = useTheme()
  const { progress } = useProgress()
  const progressValue = useSharedValue(progress)

  useEffect(() => {
    const isJump = Math.abs(progress - progressValue.value) > 0.05
    progressValue.value = withTiming(progress, {
      duration: isJump ? 200 : 1000,
      easing: Easing.linear,
    })
  }, [progress, progressValue])

  const barStyle = useAnimatedStyle(() => ({ width: `${progressValue.value * 100}%` }))

  return (
    <View style={[styles.track, { backgroundColor: 'transparent', left: inset, right: inset }]}>
      <Animated.View style={[styles.progress, { backgroundColor: theme['c-primary'] }, barStyle]} />
    </View>
  )
}

const styles = createStyle({
  track: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 3,
  },
  progress: {
    height: '100%',
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
})

export default memo(MiniProgressBar)
