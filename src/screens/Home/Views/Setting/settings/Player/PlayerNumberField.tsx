import { memo, useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { AkRow, useAk } from '../../prts'

interface Props {
  label: string
  labelEn?: string
  value: number
  min?: number
  max?: number
  step?: number
  suffix?: string
  last?: boolean
  disabled?: boolean
  wrap?: boolean
  onCommit: (value: number) => void
}

export default memo(
  ({
    label,
    labelEn,
    value,
    min = 0,
    max = Number.MAX_SAFE_INTEGER,
    step = 1,
    suffix,
    last = false,
    disabled = false,
    wrap = false,
    onCommit,
  }: Props) => {
    const theme = useTheme()
    const { s } = useAk()
    const [local, setLocal] = useState(value)

    useEffect(() => {
      setLocal(value)
    }, [value])

    const clamp = (next: number) => Math.min(Math.max(next, min), max)

    const change = (delta: number) => {
      const raw = local + delta
      const next = wrap ? (raw > max ? min : raw < min ? max : raw) : clamp(raw)
      setLocal(next)
      onCommit(next)
    }

    return (
      <AkRow
        label={label}
        labelEn={labelEn}
        last={last}
        disabled={disabled}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Pressable
              onPress={() => change(-step)}
              disabled={disabled}
              hitSlop={8}
              style={{
                width: s(26),
                height: s(26),
                borderRadius: s(26) / 2,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: s(1),
                borderColor: theme['c-border-background'],
              }}
            >
              <Text size={14} color={theme['c-font']}>
                −
              </Text>
            </Pressable>
            <Text
              size={12}
              color={theme['c-font']}
              numberOfLines={1}
              style={{ minWidth: s(56), textAlign: 'center' }}
            >
              {`${local}${suffix ? ` ${suffix}` : ''}`}
            </Text>
            <Pressable
              onPress={() => change(step)}
              disabled={disabled}
              hitSlop={8}
              style={{
                width: s(26),
                height: s(26),
                borderRadius: s(26) / 2,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: s(1),
                borderColor: theme['c-border-background'],
              }}
            >
              <Text size={14} color={theme['c-font']}>
                +
              </Text>
            </Pressable>
          </View>
        }
      />
    )
  }
)
