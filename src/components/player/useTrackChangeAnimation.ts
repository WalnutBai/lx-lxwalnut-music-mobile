import { useEffect, useMemo, useRef } from 'react'
import { Animated } from 'react-native'
import { useInteractionMotion } from '@/utils/useMotion'

// 2026-12-03: ported from Q-music. On track change the content briefly fades in with a
// small upward shift; first mount and disabled motion render directly.
export const useTrackChangeAnimation = (
  trackKey: string | number | null | undefined,
  offset = 6
) => {
  const motion = useInteractionMotion()
  const progress = useRef(new Animated.Value(1)).current
  const lastKey = useRef(trackKey)

  useEffect(() => {
    if (lastKey.current == trackKey) return
    lastKey.current = trackKey
    progress.stopAnimation()
    if (!motion) {
      progress.setValue(1)
      return
    }
    progress.setValue(0)
    Animated.timing(progress, {
      toValue: 1,
      duration: 240,
      useNativeDriver: true,
    }).start()
  }, [motion, progress, trackKey])

  return useMemo(
    () => ({
      opacity: progress,
      transform: [
        {
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [offset, 0],
          }),
        },
      ],
    }),
    [offset, progress]
  )
}
