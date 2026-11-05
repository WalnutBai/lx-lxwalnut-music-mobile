import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Animated, Modal, StyleSheet, TouchableWithoutFeedback, View } from 'react-native'

import Text from './Text'
import { useKeyboard } from '@/utils/hooks'
import useBottomInset from '@/hooks/useBottomInset'
import { useTheme } from '@/store/theme/hook'

export interface BottomSheetType {
  setVisible: (visible: boolean) => void
}

interface Props {
  title?: string
  children: React.ReactNode
  onHide?: () => void
  showBackdrop?: boolean
}

const OPEN_DURATION = 220
const CLOSE_DURATION = 160

export default forwardRef<BottomSheetType, Props>(
  ({ title, children, onHide, showBackdrop = true }, ref) => {
    const theme = useTheme()
    const bottomInset = useBottomInset()
    const { keyboardShown, keyboardHeight } = useKeyboard()
    const [visible, setVisible] = useState(false)
    const progress = useRef(new Animated.Value(0)).current

    const hide = useCallback(() => {
      Animated.timing(progress, {
        toValue: 0,
        duration: CLOSE_DURATION,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) return
        setVisible(false)
        onHide?.()
      })
    }, [progress, onHide])

    useImperativeHandle(
      ref,
      () => ({
        setVisible(next: boolean) {
          if (next) {
            setVisible(true)
            Animated.timing(progress, {
              toValue: 1,
              duration: OPEN_DURATION,
              useNativeDriver: true,
            }).start()
          } else hide()
        },
      }),
      [progress, hide]
    )

    useEffect(
      () => () => {
        progress.stopAnimation()
      },
      [progress]
    )

    if (!visible) return null

    const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [48, 0] })

    return (
      <Modal
        animationType="none"
        hardwareAccelerated
        onRequestClose={hide}
        statusBarTranslucent
        transparent
        visible
      >
        <View style={styles.overlay}>
          {showBackdrop ? (
            <TouchableWithoutFeedback onPress={hide}>
              <Animated.View
                style={[
                  StyleSheet.absoluteFill,
                  styles.mask,
                  {
                    opacity: progress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, 0.5],
                    }),
                  },
                ]}
              />
            </TouchableWithoutFeedback>
          ) : null}
          <Animated.View
            style={[
              styles.sheet,
              { backgroundColor: theme['c-popup-background'] },
              {
                marginBottom: keyboardShown ? keyboardHeight : -bottomInset,
                paddingBottom: keyboardShown ? 0 : bottomInset,
              },
              { opacity: progress, transform: [{ translateY }] },
            ]}
          >
            {title ? (
              <View style={styles.header}>
                <Text size={16} color={theme['c-font']}>
                  {title}
                </Text>
              </View>
            ) : null}
            {children}
          </Animated.View>
        </View>
      </Modal>
    )
  }
)

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  mask: {
    backgroundColor: '#000000',
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    overflow: 'hidden',
    zIndex: 1,
  },
  header: {
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
