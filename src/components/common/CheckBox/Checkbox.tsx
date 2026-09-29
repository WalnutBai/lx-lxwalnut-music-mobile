import * as React from 'react'
import { Animated, type GestureResponderEvent, StyleSheet, View, Pressable } from 'react-native'

import { Icon } from '../Icon'
import { createStyle } from '@/utils/tools'
import { getIconSize, getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'

export interface Props {
  /**
   * Status of checkbox.
   */
  status: 'checked' | 'unchecked' | 'indeterminate'
  /**
   * Whether checkbox is disabled.
   */
  disabled?: boolean
  /**
   * Function to execute on press.
   */
  onPress?: (e: GestureResponderEvent) => void

  size?: number

  /**
   * Custom color for checkbox.
   */
  tintColors: {
    true: string
    false: string
  }
}

const ANIMATION_DURATION = 200

/**
 * Checkboxes allow the selection of multiple options from a set.
 * This component follows platform guidelines for Android, but can be used
 * on any platform.
 */
const Checkbox = ({ status, disabled, size = 1, onPress, tintColors, ...rest }: Props) => {
  const checked = status === 'checked'
  const indeterminate = status === 'indeterminate'

  // 勾选框尺寸接入阻尼页缩放（见 getPageScaleSoft）：手机 k=1 逐像素不变；
  // 大屏上原 Icon 内部 scaleSizeW（3.1 封顶）会把勾选框放到远超文字的比例，
  // 改走 getIconSize（1.3 封顶，与文字同档）× k，rawSize 跳过内部缩放
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const padding = Math.round(4 * k)
  const boxSize = Math.round(getIconSize(24 * size) * k)

  const icon = indeterminate ? 'minus-box' : 'checkbox-marked'

  const { current: scaleAnim } = React.useRef<Animated.Value>(new Animated.Value(checked ? 1 : 0))

  const isFirstRendering = React.useRef<boolean>(true)

  React.useEffect(() => {
    // Do not run animation on very first rendering
    if (isFirstRendering.current) {
      isFirstRendering.current = false
      return
    }

    Animated.timing(scaleAnim, {
      toValue: checked ? 1 : 0,
      duration: ANIMATION_DURATION,
      useNativeDriver: true,
    }).start()
  }, [checked, scaleAnim])

  return (
    <Pressable
      {...rest}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ disabled, checked }}
      accessibilityLiveRegion="polite"
      style={{ ...styles.container, padding, marginLeft: -padding }}
    >
      <Icon
        allowFontScaling={false}
        name="checkbox-blank-outline"
        rawSize={boxSize}
        color={tintColors.false}
      />
      <View style={[StyleSheet.absoluteFill, styles.fillContainer]}>
        <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
          <Icon allowFontScaling={false} name={icon} rawSize={boxSize} color={tintColors.true} />
        </Animated.View>
      </View>
    </Pressable>
  )
}

Checkbox.displayName = 'Checkbox'

const styles = createStyle({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    // backgroundColor: 'rgba(0, 0, 0, 0.2)',
  },
  fillContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})

export default Checkbox
