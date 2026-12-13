import { memo } from 'react'

import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { AkRow, AkSwitch } from '../../prts'

interface Props {
  settingKey: keyof LX.AppSetting
  label?: string
  labelKey?: string
  labelEn?: string
  last?: boolean
  disabled?: boolean
}

export default memo(
  ({ settingKey, label, labelKey, labelEn, last = false, disabled = false }: Props) => {
    const t = useI18n()
    const value = useSettingValue(settingKey) as boolean
    const text = label ?? (labelKey ? t(labelKey) : String(settingKey).split('.').pop() ?? '')

    return (
      <AkRow
        label={text}
        labelEn={labelEn}
        last={last}
        active={value === true}
        right={
          <AkSwitch
            value={value === true}
            disabled={disabled}
            onChange={(next) => {
              updateSetting({ [settingKey]: next } as Partial<LX.AppSetting>)
            }}
          />
        }
      />
    )
  }
)
