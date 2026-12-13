import { memo } from 'react'

import AkButton from '../prts/AkButton'

type ButtonProps = {
  disabled?: boolean
  onPress?: () => void
  children?: React.ReactNode
  variant?: 'default' | 'primary' | 'contrast' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
}

export default memo(({ disabled, onPress, children, variant = 'default', size = 'sm' }: ButtonProps) => (
  <AkButton onPress={onPress} disabled={disabled} variant={variant} size={size}>
    {children}
  </AkButton>
))
