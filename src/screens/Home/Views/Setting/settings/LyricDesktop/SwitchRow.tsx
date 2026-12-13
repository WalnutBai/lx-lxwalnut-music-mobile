import { memo } from 'react'

import { AkRow, AkSwitch } from '../../prts'

interface Props {
  label: string
  labelEn?: string
  value: boolean
  onChange: (value: boolean) => void
  last?: boolean
  disabled?: boolean
}

export default memo(
  ({ label, labelEn, value, onChange, last = false, disabled = false }: Props) => (
    <AkRow
      label={label}
      labelEn={labelEn}
      last={last}
      active={value}
      right={<AkSwitch value={value} disabled={disabled} onChange={onChange} />}
    />
  )
)
