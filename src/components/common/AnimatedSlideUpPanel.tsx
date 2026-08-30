import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Animated, BackHandler, Easing, Modal, StyleSheet, TouchableWithoutFeedback, View } from 'react-native'
import { useWindowSize } from '@/utils/hooks'

export interface AnimatedSlideUpPanelType {
  setVisible: (visible: boolean) => void
}

interface Props {
  children: React.ReactNode
  onHide?: () => void
  onHeightChange?: (height: number) => void
  height: number
}

const AnimatedSlideUpPanel = forwardRef<AnimatedSlideUpPanelType, Props>(
  ({ children, onHide, onHeightChange, height }, ref) => {
    const { height: windowHeight } = useWindowSize()
    const [isVisible, setIsVisible] = useState(false)
    const animatedValue = useRef(new Animated.Value(windowHeight)).current

    const show = useCallback(() => {
      setIsVisible(true)
      animatedValue.setValue(windowHeight)
      Animated.timing(animatedValue, {
        toValue: 0,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start()
    }, [animatedValue, windowHeight])

    const hide = useCallback(() => {
      Animated.timing(animatedValue, {
        toValue: windowHeight,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        setIsVisible(false)
        onHide?.()
      })
    }, [animatedValue, onHide, windowHeight])

    useImperativeHandle(ref, () => ({
      setVisible(visible) {
        if (visible) show()
        else if (isVisible) hide()
      },
    }), [hide, isVisible, show])

    useEffect(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!isVisible) return false
        hide()
        return true
      })
      return () => subscription.remove()
    }, [hide, isVisible])

    if (!isVisible) return null

    return (
      <Modal
        animationType="none"
        hardwareAccelerated
        onRequestClose={hide}
        statusBarTranslucent
        transparent
        visible
      >
        <View style={StyleSheet.absoluteFill}>
          <TouchableWithoutFeedback onPress={hide}>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: 'rgba(0, 0, 0, 0.45)',
                  opacity: animatedValue.interpolate({
                    inputRange: [0, windowHeight],
                    outputRange: [1, 0],
                  }),
                },
              ]}
            />
          </TouchableWithoutFeedback>
          <Animated.View
            onLayout={(event) => onHeightChange?.(event.nativeEvent.layout.height)}
            style={[styles.panel, { height, transform: [{ translateY: animatedValue }] }]}
          >
            {children}
          </Animated.View>
        </View>
      </Modal>
    )
  }
)

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
})

export default AnimatedSlideUpPanel
