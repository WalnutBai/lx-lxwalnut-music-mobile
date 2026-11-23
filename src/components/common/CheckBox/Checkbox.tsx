import * as React from 'react'
import { type GestureResponderEvent, StyleSheet, View, Pressable } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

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

  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const padding = Math.round(4 * k)
  const boxSize = Math.round(getIconSize(24 * size) * k)

  const icon = indeterminate ? 'minus-box' : 'checkbox-marked'

  const scale = useSharedValue(checked ? 1 : 0)

  const isFirstRendering = React.useRef<boolean>(true)

  React.useEffect(() => {
    if (isFirstRendering.current) {
      isFirstRendering.current = false
      return
    }

    scale.value = withTiming(checked ? 1 : 0, { duration: ANIMATION_DURATION })
  }, [checked, scale])

  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))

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
        <Animated.View style={iconStyle}>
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
  },
  fillContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})

export default Checkbox
