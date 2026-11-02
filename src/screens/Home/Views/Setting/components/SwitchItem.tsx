import { memo } from 'react'

import SettingRow from './SettingRow'
import Switch from '@/components/common/Switch'

export interface SwitchItemProps {
  label: string
  desc?: string
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  last?: boolean
}

export default memo(
  ({ label, desc, value, onChange, disabled, last }: SwitchItemProps) => (
    <SettingRow
      label={label}
      desc={desc}
      disabled={disabled}
      last={last}
      onPress={() => {
        onChange(!value)
      }}
      right={<Switch value={value} onChange={onChange} disabled={disabled} />}
    />
  )
)
