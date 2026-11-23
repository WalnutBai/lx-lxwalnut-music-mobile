import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { createStyle } from '@/utils/tools'
import { useIsPlay } from '@/store/player/hook'

export default ({ color = '#1cd0a6' }: { color?: string }) => {
  const isPlay = useIsPlay()
  const bar1 = useSharedValue(0.3)
  const bar2 = useSharedValue(0.8)
  const bar3 = useSharedValue(0.5)
  const bar4 = useSharedValue(0.2)

  useEffect(() => {
    if (isPlay) {
      bar1.value = withRepeat(
        withSequence(withTiming(1, { duration: 400 }), withTiming(0.2, { duration: 400 })),
        -1
      )
      bar2.value = withDelay(
        100,
        withRepeat(
          withSequence(withTiming(1, { duration: 500 }), withTiming(0.2, { duration: 500 })),
          -1
        )
      )
      bar3.value = withDelay(
        200,
        withRepeat(
          withSequence(withTiming(1, { duration: 350 }), withTiming(0.2, { duration: 350 })),
          -1
        )
      )
      bar4.value = withDelay(
        50,
        withRepeat(
          withSequence(withTiming(1, { duration: 450 }), withTiming(0.2, { duration: 450 })),
          -1
        )
      )
      return
    }

    cancelAnimation(bar1)
    cancelAnimation(bar2)
    cancelAnimation(bar3)
    cancelAnimation(bar4)
    bar1.value = withTiming(0.2, { duration: 200 })
    bar2.value = withTiming(0.4, { duration: 200 })
    bar3.value = withTiming(0.2, { duration: 200 })
    bar4.value = withTiming(0.3, { duration: 200 })
  }, [isPlay, bar1, bar2, bar3, bar4])

  const style1 = useAnimatedStyle(() => ({ transform: [{ scaleY: bar1.value }] }))
  const style2 = useAnimatedStyle(() => ({ transform: [{ scaleY: bar2.value }] }))
  const style3 = useAnimatedStyle(() => ({ transform: [{ scaleY: bar3.value }] }))
  const style4 = useAnimatedStyle(() => ({ transform: [{ scaleY: bar4.value }] }))

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.bar, { backgroundColor: color }, style1]} />
      <Animated.View style={[styles.bar, { backgroundColor: color }, style2]} />
      <Animated.View style={[styles.bar, { backgroundColor: color }, style3]} />
      <Animated.View style={[styles.bar, { backgroundColor: color }, style4]} />
    </View>
  )
}

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    width: 14,
    height: 14,
  },
  bar: {
    width: 2.5,
    height: '100%',
    borderRadius: 1,
  },
})
