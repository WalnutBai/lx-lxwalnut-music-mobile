import { useEffect, useRef } from 'react'
import { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useInteractionMotion } from '@/utils/useMotion'

export const useTrackChangeAnimation = (
  trackKey: string | number | null | undefined,
  offset = 6
) => {
  const motion = useInteractionMotion()
  const progress = useSharedValue(1)
  const lastKey = useRef(trackKey)

  useEffect(() => {
    if (lastKey.current == trackKey) return
    lastKey.current = trackKey
    if (!motion) {
      progress.value = 1
      return
    }
    progress.value = 0
    progress.value = withTiming(1, { duration: 240 })
  }, [motion, progress, trackKey])

  return useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: offset * (1 - progress.value) }],
  }))
}
