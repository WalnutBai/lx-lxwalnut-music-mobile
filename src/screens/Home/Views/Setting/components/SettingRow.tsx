import { memo } from 'react'

import AkRow from '../prts/AkRow'

interface SettingRowProps {
  label: string
  desc?: string
  labelEn?: string
  right?: React.ReactNode
  onPress?: () => void
  disabled?: boolean
  last?: boolean
  danger?: boolean
}

export default memo(({ label, desc, labelEn, right, onPress, disabled = false, last, danger }: SettingRowProps) => (
  <AkRow
    label={label}
    desc={desc}
    labelEn={labelEn}
    right={right}
    onPress={onPress}
    disabled={disabled}
    last={last}
    danger={danger}
  />
))
