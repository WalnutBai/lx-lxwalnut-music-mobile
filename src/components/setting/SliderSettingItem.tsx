import { memo, useCallback, useState } from 'react'
import { View } from 'react-native'

import AkSlider from '@/components/common/AkSlider'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

type NumberSettingKey = {
  [K in keyof LX.AppSetting]: LX.AppSetting[K] extends number ? K : never
}[keyof LX.AppSetting]

interface Props {
  settingKey: NumberSettingKey
  title: string
  min: number
  max: number
  step?: number
  fallback?: number
  clampToRange?: boolean
  suffix?: string
  formatValue?: (value: number) => string
  onCommit?: (value: number) => void | Promise<void>
}

export default memo(
  ({
    settingKey,
    title,
    min,
    max,
    step,
    fallback,
    clampToRange = true,
    suffix,
    formatValue,
    onCommit,
  }: Props) => {
    const t = useI18n()
    const { ak, s } = useAk()
    const stored = useSettingValue(settingKey) as number | undefined
    const base = clampToRange
      ? Math.min(max, Math.max(min, stored ?? fallback ?? min))
      : (stored ?? fallback ?? min)

    const [dragValue, setDragValue] = useState(base)
    const [isSliding, setSliding] = useState(false)

    const handleSlidingStart = useCallback(() => {
      setSliding(true)
    }, [])

    const handleValueChange = useCallback((value: number) => {
      setDragValue(value)
    }, [])

    const handleSlidingComplete = useCallback(
      (value: number) => {
        setSliding(false)
        if (base === value) return
        const write = () => {
          updateSetting({ [settingKey]: value } as Partial<LX.AppSetting>)
        }
        if (!onCommit) {
          write()
          return
        }
        void Promise.resolve(onCommit(value)).then(write)
      },
      [base, onCommit, settingKey]
    )

    const shown = Math.round(isSliding ? dragValue : base)
    const text = formatValue ? formatValue(shown) : `${shown}${suffix ?? ''}`

    return (
      <View
        style={{
          height: s(46),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(14),
          gap: s(10),
        }}
      >
        <Text
          size={14}
          color={ak.fg}
          numberOfLines={1}
          style={{ width: s(136), flexShrink: 0 }}
        >
          {t(title as any)}
        </Text>
        <AkSlider
          style={{ flex: 1 }}
          value={base}
          minimumValue={min}
          maximumValue={max}
          step={step}
          onSlidingStart={handleSlidingStart}
          onValueChange={handleValueChange}
          onSlidingComplete={handleSlidingComplete}
        />
        <Text
          size={12}
          color={ak.fgMuted}
          numberOfLines={1}
          style={{ width: s(46), textAlign: 'right' }}
        >
          {text}
        </Text>
      </View>
    )
  }
)
