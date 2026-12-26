import { memo, useEffect, useState } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import Slider from '@react-native-community/slider'

import { useAk } from '@/screens/Home/Views/Setting/prts'

export interface AkSliderProps {
  value: number
  minimumValue: number
  maximumValue: number
  step?: number
  disabled?: boolean
  onValueChange?: (value: number) => void
  onSlidingStart?: (value: number) => void
  onSlidingComplete?: (value: number) => void
  style?: StyleProp<ViewStyle>
}

export default memo(
  ({
    value,
    minimumValue,
    maximumValue,
    step,
    disabled = false,
    onValueChange,
    onSlidingStart,
    onSlidingComplete,
    style,
  }: AkSliderProps) => {
    const { ak, s } = useAk()
    const accent = disabled ? ak.fgSubtle : ak.accent
    const [ready, setReady] = useState(false)
    useEffect(() => {
      const timer = setTimeout(() => setReady(true), 60)
      return () => clearTimeout(timer)
    }, [])
    if (!ready) return <View style={[{ height: s(32), opacity: 0 }, style]} />

    return (
      <Slider
        style={[{ height: s(32) }, style]}
        minimumValue={minimumValue}
        maximumValue={maximumValue}
        value={value}
        step={step}
        disabled={disabled}
        minimumTrackTintColor={accent}
        maximumTrackTintColor={ak.border}
        thumbTintColor={accent}
        onValueChange={onValueChange}
        onSlidingStart={onSlidingStart}
        onSlidingComplete={onSlidingComplete}
      />
    )
  }
)
