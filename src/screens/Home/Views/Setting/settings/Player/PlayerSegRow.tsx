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
  activeId: string
  active?: boolean
  last?: boolean
  onSelect: (id: string) => void
}

export default memo(({ label, labelEn, options, activeId, active, last = false, onSelect }: Props) => (
  <AkRow
    label={label}
    labelEn={labelEn}
    active={active}
    last={last}
    right={<AkSeg options={options} activeId={activeId} onSelect={onSelect} />}
  />
))
