import { memo, useEffect, useState } from 'react'
import { View } from 'react-native'

import AkSlider from '@/components/common/AkSlider'
import Text from '@/components/common/Text'
import AkRow from '@/screens/Home/Views/Setting/prts/AkRow'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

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
    last = false,
  }: Props) => {
    const { ak, s } = useAk()
    const [local, setLocal] = useState(value)

    useEffect(() => {
      setLocal(value)
    }, [value])

    const text = formatValue ? formatValue(local) : `${local}${suffix ?? ''}`

    return (
      <AkRow
        label={label}
        last={last}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', width: s(168) }}>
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
              size={11}
              color={ak.fgMuted}
              numberOfLines={1}
              style={{ width: s(34), textAlign: 'right' }}
            >
              {text}
            </Text>
          </View>
        }
      />
    )
  }
)
