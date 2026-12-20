import { memo } from 'react'

import AkGrid from '../../prts/AkGrid'
import AkGridCell from '../../prts/AkGridCell'
import AkSwitch from '../../prts/AkSwitch'

export interface CheckGridItem {
  key: string
  label: string
  labelEn?: string
  value: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}

interface Props {
  items: CheckGridItem[]
}

export default memo(({ items }: Props) => {
  return (
    <AkGrid compact>
      {items.map((item, index) => (
        <AkGridCell
          key={item.key}
          label={item.label}
          labelEn={item.labelEn}
          active={item.value}
          compact
          odd={index % 2 === 1}
          onPress={item.disabled ? undefined : () => item.onChange(!item.value)}
          right={
            <AkSwitch value={item.value} onChange={item.onChange} disabled={item.disabled} />
          }
        />
      ))}
    </AkGrid>
  )
})
