import { memo } from 'react'

import AkRow from '../../prts/AkRow'
import AkSeg from '../../prts/AkSeg'

interface Option {
  id: string
  label: string
}

interface Props {
  label: string
  labelEn?: string
  options: Option[]
  value: string
  last?: boolean
  onChange: (id: string) => void
}

export default memo(({ label, labelEn, options, value, last = false, onChange }: Props) => (
  <AkRow
    label={label}
    labelEn={labelEn}
    last={last}
    right={<AkSeg options={options} activeId={value} onSelect={onChange} />}
  />
))
