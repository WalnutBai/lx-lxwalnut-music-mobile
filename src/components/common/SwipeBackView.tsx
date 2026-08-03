import { memo, useRef } from 'react'
import { Animated, Dimensions, PanResponder, type ViewStyle } from 'react-native'

// 左边缘触发宽度
const EDGE_WIDTH = 36
// 触发返回的最小滑动距离（屏幕宽度的比例）
const POP_RATIO = 0.25

interface Props {
  onBack: () => void
  children: React.ReactNode
  style?: ViewStyle | ViewStyle[]
}

/**
 * 左边缘侧滑返回容器。
 * 用 PanResponder 检测从左边缘起始的右滑手势，页面跟随手指移动，
 * 松手时超过屏幕宽度 1/4 则触发 onBack（带滑出动画），否则回弹。
 * 不影响子组件的垂直滚动与点击。
 */
const SwipeBackView = memo(({ onBack, children, style }: Props) => {
  const translateX = useRef(new Animated.Value(0)).current
  const moving = useRef(false)

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) => {
        // 仅当手势起始点在左边缘，且以水平向右滑动为主时接管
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
            // 重置位移，下次进入时从 0 开始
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
