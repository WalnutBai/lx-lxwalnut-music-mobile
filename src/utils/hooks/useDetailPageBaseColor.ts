import { useMemo } from 'react'
import { useTheme } from '@/store/theme/hook'
import useCoverPalette from './useCoverPalette'
import { tintPageBase } from '@/core/bgTune'

export default function useDetailPageBaseColor(picUrl?: string | null): string {
  const theme = useTheme()
  const coverColor = useCoverPalette(picUrl)
  return useMemo(
    () => tintPageBase(theme['c-main-background'], coverColor),
    [theme, coverColor]
  )
}
