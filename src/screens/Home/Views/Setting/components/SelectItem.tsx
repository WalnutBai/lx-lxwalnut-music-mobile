import { memo, useRef } from 'react'

import SettingRow from './SettingRow'
import Select, { type SelectOption, type SelectType } from './Select'

export interface SelectItemProps {
  label: string
  desc?: string
  options: readonly SelectOption[]
  activeId: string
  onSelect: (id: string) => void
  disabled?: boolean
  minWidth?: number
  last?: boolean
}

export default memo(
  ({ label, desc, options, activeId, onSelect, disabled, minWidth, last }: SelectItemProps) => {
    const selectRef = useRef<SelectType>(null)

    return (
      <SettingRow
        label={label}
        desc={desc}
        disabled={disabled}
        last={last}
        onPress={() => selectRef.current?.show()}
        right={
          <Select
            ref={selectRef}
            options={options}
            activeId={activeId}
            onSelect={onSelect}
            disabled={disabled}
            minWidth={minWidth}
          />
        }
      />
    )
  }
)
