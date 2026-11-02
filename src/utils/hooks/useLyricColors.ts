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
      inactive: rgba(isLightText ? 0.8 : 0.74),
      activeTranslation: rgba(isLightText ? 0.82 : 0.76),
      inactiveTranslation: rgba(isLightText ? 0.62 : 0.56),
      wordUnplayed: rgba(isLightText ? 0.44 : 0.38),
    }
  }, [ink])
}
