import { useState, useCallback, useRef, forwardRef, useImperativeHandle } from 'react'
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import Loading from './Loading'

export interface LoadingMaskType {
  setVisible: (visible: boolean) => void
}

export default forwardRef<LoadingMaskType, {}>((props, ref) => {
  const theme = useTheme()
  const t = useI18n()
  const fade = useSharedValue(0)
  const [maskVisible, setMaskVisible] = useState(false)

  const handleShow = useCallback(() => {
    setMaskVisible(true)
    fade.value = withTiming(1, { duration: 200 })
  }, [fade])

  const handleHide = useCallback(() => {
    fade.value = withTiming(0, { duration: 300 }, (finished) => {
      if (finished) runOnJS(setMaskVisible)(false)
    })
  }, [fade])

  useImperativeHandle(ref, () => ({
    setVisible(visible: boolean) {
      if (maskVisible == visible) return
      visible ? handleShow() : handleHide()
    },
  }))

  const animStyle = useAnimatedStyle(() => ({ opacity: fade.value }))

  return maskVisible ? (
    <Animated.View
      style={[styles.container, { backgroundColor: theme['c-main-background'] }, animStyle]}
    >
      <Loading size={25} label={t('list_loading')} />
    </Animated.View>
  ) : null
})

const styles = createStyle({
  container: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
    height: '100%',
    zIndex: 10,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
})
