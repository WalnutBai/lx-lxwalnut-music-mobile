import { memo, useCallback, useState } from 'react'
import { View } from 'react-native'

import SubTitle from '@/screens/Home/Views/Setting/components/SubTitle'
import Slider, { type SliderProps } from '@/screens/Home/Views/Setting/components/Slider'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'

/** Number-valued settings, e.g. `theme.bottomPlayerBgOpacity`. */
type NumberSettingKey = {
  [K in keyof LX.AppSetting]: LX.AppSetting[K] extends number ? K : never
}[keyof LX.AppSetting]

interface Props {
  /** The setting this row writes. Written only on release, never while dragging. */
  settingKey: NumberSettingKey
  /** i18n key of the section title. */
  title: string
  min: number
  max: number
  step?: number
  /** Used when the stored value is missing or not finite. Also the floor of the clamp. */
  fallback?: number
  /** Clamp the stored value into `[min, max]` before rendering. Defaults to true. */
  clampToRange?: boolean
  /** Display formatter for the number shown on the left. Defaults to `String(value)`. */
  formatValue?: (value: number) => string
  /**
   * Side effect that must finish before the setting is written (e.g. a native call).
   * When provided, the write happens after it resolves; a rejection skips the write.
   */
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
    formatValue,
    onCommit,
  }: Props) => {
    const t = useI18n()
    const theme = useTheme()
    const stored = useSettingValue(settingKey) as number | undefined
    const base = clampToRange
      ? Math.min(max, Math.max(min, stored ?? fallback ?? min))
      : (stored ?? fallback ?? min)

    const [dragValue, setDragValue] = useState(base)
    const [isSliding, setSliding] = useState(false)

    const handleSlidingStart = useCallback<NonNullable<SliderProps['onSlidingStart']>>(() => {
      setSliding(true)
    }, [])

    const handleValueChange = useCallback<NonNullable<SliderProps['onValueChange']>>((value) => {
      setDragValue(value)
    }, [])

    const handleSlidingComplete = useCallback<NonNullable<SliderProps['onSlidingComplete']>>(
      (value) => {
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

    const shown = isSliding ? dragValue : base

    return (
      <SubTitle title={t(title as any)}>
        <View style={styles.content}>
          <Text style={[styles.value, { color: theme['c-primary-font'] }]}>
            {formatValue ? formatValue(shown) : shown}
          </Text>
          <Slider
            minimumValue={min}
            maximumValue={max}
            onSlidingComplete={handleSlidingComplete}
            onValueChange={handleValueChange}
            onSlidingStart={handleSlidingStart}
            step={step}
            value={base}
          />
        </View>
      </SubTitle>
    )
  }
)

const styles = createStyle({
  content: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
  },
  value: {
    width: 44,
    textAlign: 'right',
    marginRight: 4,
  },
})
