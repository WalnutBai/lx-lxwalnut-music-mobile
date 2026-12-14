import { memo, useEffect, useState } from 'react'
import { View } from 'react-native'

import AkSlider from '@/components/common/AkSlider'
import Text from '@/components/common/Text'
import { useSheetPalette } from '@/components/common/menu/sheetKit'

interface Props {
  label: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  formatValue?: (value: number) => string
  onCommit: (value: number) => void
  onValueChange?: (value: number) => void
  onSlidingStart?: () => void
  onSlidingComplete?: (value: number) => void
  last?: boolean
}

export default memo(
  ({
    label,
    value,
    min,
    max,
    step = 1,
    suffix,
    formatValue,
    onCommit,
    onValueChange,
    onSlidingStart,
    onSlidingComplete,
  }: Props) => {
    const { s, palette } = useSheetPalette()
    const [local, setLocal] = useState(value)

    useEffect(() => {
      setLocal(value)
    }, [value])

    const text = formatValue ? formatValue(local) : `${local}${suffix ?? ''}`

    return (
      <View
        style={{
          height: s(52),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(14),
          gap: s(10),
        }}
      >
        <Text
          size={14}
          color={palette.fg}
          numberOfLines={1}
          style={{ width: s(96), flexShrink: 0 }}
        >
          {label}
        </Text>
        <AkSlider
          style={{ flex: 1 }}
          value={local}
          minimumValue={min}
          maximumValue={max}
          step={step}
          onValueChange={(next) => {
            setLocal(next)
            onValueChange?.(next)
          }}
          onSlidingStart={() => {
            onSlidingStart?.()
          }}
          onSlidingComplete={(next) => {
            const rounded = Math.round(next)
            onCommit(rounded)
            onSlidingComplete?.(rounded)
          }}
        />
        <Text
          size={12}
          color={palette.fg2}
          numberOfLines={1}
          style={{ width: s(46), textAlign: 'right' }}
        >
          {text}
        </Text>
      </View>
    )
  }
)
