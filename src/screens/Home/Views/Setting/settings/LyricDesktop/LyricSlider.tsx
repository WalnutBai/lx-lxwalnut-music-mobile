import { memo, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'

import AkSlider from '@/components/common/AkSlider'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { AkRow, useAk } from '../../prts'

interface Props {
  label: string
  labelEn?: string
  value: number
  min: number
  max: number
  step?: number
  active?: boolean
  last?: boolean
  suffix?: string
  formatValue?: (value: number) => string
  onCommit: (value: number) => void
}

export default memo(
  ({
    label,
    labelEn,
    value,
    min,
    max,
    step = 1,
    active = false,
    last = false,
    suffix,
    formatValue,
    onCommit,
  }: Props) => {
    const theme = useTheme()
    const { s } = useAk()
    const [local, setLocal] = useState(value)
    const slidingRef = useRef(false)

    useEffect(() => {
      setLocal(value)
    }, [value])

    const text = formatValue ? formatValue(local) : `${local}${suffix ?? ''}`

    return (
      <AkRow
        label={label}
        labelEn={labelEn}
        last={last}
        active={active}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', width: s(168) }}>
            <AkSlider
              style={{ flex: 1 }}
              value={local}
              minimumValue={min}
              maximumValue={max}
              step={step}
              onSlidingStart={() => {
                slidingRef.current = true
              }}
              onValueChange={(next) => {
                if (!slidingRef.current) return
                setLocal(next)
              }}
              onSlidingComplete={(next) => {
                if (!slidingRef.current) return
                slidingRef.current = false
                const rounded = Math.round(next)
                if (rounded === value) return
                onCommit(rounded)
              }}
            />
            <Text
              size={11}
              color={theme['c-font-label']}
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
