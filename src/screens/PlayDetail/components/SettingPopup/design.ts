import { useMemo } from 'react'

import { useTheme } from '@/store/theme/hook'

const toRgba = (color: string, alpha: number): string => {
  const hex = (color ?? '').replace('#', '')
  if (hex.length !== 6) return color
  const r = parseInt(hex.slice(0, 2), 16)
  const g = parseInt(hex.slice(2, 4), 16)
  const b = parseInt(hex.slice(4, 6), 16)
  if (Number.isNaN(r + g + b)) return color
  return `rgba(${r},${g},${b},${alpha})`
}

export const useDesign = () => {
  const theme = useTheme()

  return useMemo(
    () => ({
      accent: theme['c-primary'],
      accentSoft: toRgba(theme['c-primary'], 0.14),
      band: theme['c-main-background'],
      border: theme['c-border-background'],
      card: theme['c-surface'],
      dim: theme['c-font-label'],
      line: theme['c-border-background'],
      sheet: theme['c-main-background'],
      text: theme['c-font'],
    }),
    [theme]
  )
}
