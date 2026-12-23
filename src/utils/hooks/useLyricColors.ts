//
//
//
import { useMemo } from 'react'
import usePlayerInk from '@/screens/PlayDetail/usePlayerInk'
import { luminance, parseColor, toCssRgba } from '@/utils/color'

export interface LyricColors {
  active: string
  inactive: string
  activeTranslation: string
  inactiveTranslation: string
  wordUnplayed: string
}

export default function useLyricColors(): LyricColors | null {
  const ink = usePlayerInk()
  return useMemo(() => {
    if (!ink) return null
    const rgb = parseColor(ink)
    const isLightText = luminance(rgb) > 0.5
    const rgba = (alpha: number) => toCssRgba(rgb, alpha)
    return {
      active: ink,
      inactive: rgba(isLightText ? 0.46 : 0.44),
      activeTranslation: rgba(isLightText ? 0.78 : 0.72),
      inactiveTranslation: rgba(isLightText ? 0.42 : 0.36),
      wordUnplayed: rgba(isLightText ? 0.34 : 0.3),
    }
  }, [ink])
}
