import { memo, useRef } from 'react'
import { Animated, Dimensions, PanResponder, type ViewStyle } from 'react-native'

const EDGE_WIDTH = 36
const POP_RATIO = 0.25

interface Props {
  onBack: () => void
  children: React.ReactNode
  style?: ViewStyle | ViewStyle[]
}

const SwipeBackView = memo(({ onBack, children, style }: Props) => {
  const translateX = useRef(new Animated.Value(0)).current
  const moving = useRef(false)

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) => {
        return g.x0 < EDGE_WIDTH && g.dx > 12 && g.dx > Math.abs(g.dy) * 1.4
      },
      onPanResponderGrant: () => {
        moving.current = true
      },
      onPanResponderMove: (_e, g) => {
        translateX.setValue(Math.max(0, g.dx))
      },
      onPanResponderRelease: (_e, g) => {
        moving.current = false
        const width = Dimensions.get('window').width
        if (g.dx > width * POP_RATIO) {
          Animated.timing(translateX, {
            toValue: width,
            duration: 200,
            useNativeDriver: true,
          }).start(() => {
            onBack()
            translateX.setValue(0)
          })
        } else {
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            friction: 9,
            tension: 65,
          }).start()
        }
      },
      onPanResponderTerminate: () => {
        moving.current = false
        Animated.spring(translateX, {
          toValue: 0,
          useNativeDriver: true,
        }).start()
      },
    })
  ).current

  return (
    <Animated.View
      style={[{ flex: 1, transform: [{ translateX }] }, style]}
      {...panResponder.panHandlers}
    >
      {children}
    </Animated.View>
  )
})

export default SwipeBackView
