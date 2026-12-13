import { memo } from 'react'

import AkSwitch from '@/screens/Home/Views/Setting/prts/AkSwitch'

interface SwitchProps {
  value: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
}

export default memo(({ value, onChange, disabled = false }: SwitchProps) => (
  <AkSwitch value={value} onChange={onChange} disabled={disabled} />
))
