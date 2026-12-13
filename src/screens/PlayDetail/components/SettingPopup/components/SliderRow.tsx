import { memo, useEffect, useState } from 'react'
import { View } from 'react-native'

import AkSlider from '@/components/common/AkSlider'
import Text from '@/components/common/Text'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

interface Props {
  label: string
  labelEn?: string
  value: number
  min?: number
  max?: number
  step?: number
  suffix?: string
  formatValue?: (value: number) => string
  onChange: (value: number) => void
}

export default memo(
  ({
    label,
    labelEn,
    value,
    min = 0,
    max = 100,
    step = 1,
    suffix,
    formatValue,
    onChange,
  }: Props) => {
    const { ak, s } = useAk()
    const [local, setLocal] = useState(value)

    useEffect(() => {
      setLocal(value)
    }, [value])

    return (
      <View style={{ paddingHorizontal: s(10), paddingVertical: s(6) }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: s(6) }}>
          <Text size={12} color={ak.fg} numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>
            {label}
          </Text>
          {labelEn ? (
            <Text size={8} color={ak.fgSubtle} numberOfLines={1} style={{ fontFamily: 'monospace' }}>
              {labelEn}
            </Text>
          ) : null}
          <Text size={10} color={ak.fgMuted} style={{ fontFamily: 'monospace' }}>
            {formatValue ? formatValue(local) : `${local}${suffix ?? ''}`}
          </Text>
        </View>
        <AkSlider
          value={local}
          minimumValue={min}
          maximumValue={max}
          step={step}
          onValueChange={setLocal}
          onSlidingComplete={(next) => onChange(Math.round(next))}
        />
      </View>
    )
  }
)
