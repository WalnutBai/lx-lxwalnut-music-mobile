import { memo } from 'react'

import AkSlider from './AkSlider'

export interface SliderProps {
  value: number
  minimumValue: number
  maximumValue: number
  step?: number
  onValueChange?: (value: number) => void
  onSlidingStart?: (value: number) => void
  onSlidingComplete?: (value: number) => void
}

export default memo(
  ({
    value,
    minimumValue,
    maximumValue,
    onSlidingStart,
    onSlidingComplete,
    onValueChange,
    step,
  }: SliderProps) => (
    <AkSlider
      value={value}
      minimumValue={minimumValue}
      maximumValue={maximumValue}
      step={step}
      onSlidingStart={onSlidingStart}
      onSlidingComplete={onSlidingComplete}
      onValueChange={(next) => {
        onValueChange?.(Math.max(next, minimumValue))
      }}
      style={{ flexGrow: 1, flexShrink: 0 }}
    />
  )
)
