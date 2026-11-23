import { memo, useCallback, useRef } from 'react'
import { Dimensions, PanResponder, type ViewStyle } from 'react-native'
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'

const EDGE_WIDTH = 36
const POP_RATIO = 0.25

interface Props {
  onBack: () => void
  children: React.ReactNode
  style?: ViewStyle | ViewStyle[]
}

const SwipeBackView = memo(({ onBack, children, style }: Props) => {
  const translateX = useSharedValue(0)
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack

  const finishBack = useCallback(() => {
    onBackRef.current()
    translateX.value = 0
  }, [translateX])

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) => {
        return g.x0 < EDGE_WIDTH && g.dx > 12 && g.dx > Math.abs(g.dy) * 1.4
      },
      onPanResponderGrant: () => {},
      onPanResponderMove: (_e, g) => {
        translateX.value = Math.max(0, g.dx)
      },
      onPanResponderRelease: (_e, g) => {
        const width = Dimensions.get('window').width
        if (g.dx > width * POP_RATIO) {
          translateX.value = withTiming(width, { duration: 200 }, (finished) => {
            if (finished) runOnJS(finishBack)()
          })
        } else {
          translateX.value = withSpring(0, { damping: 18, stiffness: 180 })
        }
      },
      onPanResponderTerminate: () => {
        translateX.value = withSpring(0, { damping: 18, stiffness: 180 })
      },
    })
  ).current

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }))

  return (
    <Animated.View style={[{ flex: 1 }, animStyle, style]} {...panResponder.panHandlers}>
      {children}
    </Animated.View>
  )
})

export default SwipeBackView
