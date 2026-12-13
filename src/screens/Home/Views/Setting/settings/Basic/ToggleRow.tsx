import { memo } from 'react'

import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { AkRow, AkSwitch } from '../../prts'

interface Props {
  settingKey: keyof LX.AppSetting
  label: string
  labelEn?: string
  last?: boolean
  disabled?: boolean
}

export default memo(({ settingKey, label, labelEn, last = false, disabled = false }: Props) => {
  const value = useSettingValue(settingKey) as boolean

  return (
    <AkRow
      label={label}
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
})
