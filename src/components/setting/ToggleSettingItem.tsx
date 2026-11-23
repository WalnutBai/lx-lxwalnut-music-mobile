import { memo, type ReactNode } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '@/screens/Home/Views/Setting/components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

/** Boolean-valued settings, e.g. `player.startupAutoPlay`. */
type BooleanSettingKey = {
  [K in keyof LX.AppSetting]: LX.AppSetting[K] extends boolean ? K : never
}[keyof LX.AppSetting]

interface Props {
  /** The setting this row writes. A single boolean key. */
  settingKey: BooleanSettingKey
  /** i18n key of the row label. */
  label: string
  /** i18n key of the help dialog title. Defaults to `label` when only `helpDesc` is given. */
  helpTitle?: string
  /** i18n key of the help dialog body. */
  helpDesc?: string
  disabled?: boolean
  /**
   * Show and write the opposite of the stored value (e.g. `player.isHandleAudioFocus` is stored
   * as "handle focus" while the row reads "audio mix"). Defaults to false.
   */
  invert?: boolean
  /** Optional trailing node rendered to the right of the row. Omitted means no extra wrapper. */
  right?: ReactNode
  /**
   * Replace the default write (`{ [settingKey]: value }`) when the setting is coupled with
   * another key or needs a side effect. Callers must still write `settingKey` themselves.
   */
  onChange?: (value: boolean) => void
}

export default memo(
  ({
    settingKey,
    label,
    helpTitle,
    helpDesc,
    disabled = false,
    invert = false,
    right,
    onChange,
  }: Props) => {
    const t = useI18n()
    const value = useSettingValue(settingKey)

    const handleChange = (next: boolean) => {
      if (onChange) {
        onChange(next)
        return
      }
      const write = invert ? !next : next
      updateSetting({ [settingKey]: write } as Partial<LX.AppSetting>)
    }

    const item = (
      <CheckBoxItem
        check={invert ? !value : value}
        label={t(label as any)}
        helpTitle={helpDesc ? t((helpTitle ?? label) as any) : undefined}
        helpDesc={helpDesc ? t(helpDesc as any) : undefined}
        disabled={disabled}
        onChange={handleChange}
      />
    )

    if (!right) return item

    return (
      <View style={styles.row}>
        <View style={styles.grow}>{item}</View>
        {right}
      </View>
    )
  }
)

const styles = createStyle({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  grow: {
    flexGrow: 1,
    flexShrink: 1,
  },
})
