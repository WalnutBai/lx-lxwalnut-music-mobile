import { memo, useCallback, useEffect } from 'react'
import { useWindowDimensions } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

const IN_MS = 340
const OUT_MS = 300
const EASING = Easing.out(Easing.quad)

interface Props {
  children: (close: () => void) => React.ReactNode
  onClosed: () => void
}

/*
  In-page detail panel that slides in from the right edge.

  This is the same motion the pager uses (340ms, outQuad, coming in from the right),
  applied to details that are mounted inside a page rather than pushed as a screen -
  e.g. opening a chart or a playlist from the leaderboard page.

  `close` must be handed to the child's back handler: it plays the exit before the
  parent unmounts the panel, otherwise it would disappear without a transition.
*/
export default memo(({ children, onClosed }: Props) => {
  const { width } = useWindowDimensions()
  const offset = useSharedValue(Math.max(1, width))

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }))

  useEffect(() => {
    offset.value = withTiming(0, { duration: IN_MS, easing: EASING })
  }, [offset])

  const close = useCallback(() => {
    offset.value = withTiming(
      Math.max(1, width),
      { duration: OUT_MS, easing: EASING },
      (finished) => {
        if (finished) runOnJS(onClosed)()
      }
    )
  }, [offset, onClosed, width])

  return (
    <Animated.View
      renderToHardwareTextureAndroid
      style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }, animatedStyle]}
    >
      {children(close)}
    </Animated.View>
  )
})
