import { memo } from 'react'

import AkRow from '../prts/AkRow'
import AkSwitch from '../prts/AkSwitch'

interface SwitchItemProps {
  label: string
  desc?: string
  labelEn?: string
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
  last?: boolean
}

export default memo(({ label, desc, labelEn, value, onChange, disabled, last }: SwitchItemProps) => (
  <AkRow
    label={label}
    desc={desc}
    labelEn={labelEn}
    disabled={disabled}
    last={last}
    active={value}
    onPress={() => {
      onChange(!value)
    }}
    right={<AkSwitch value={value} onChange={onChange} disabled={disabled} />}
  />
))
