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
    // 2026-12-04: 增大当前行与其余行的对比度。此前 active=ink(默认纯白)、
    // inactive=ink@0.8，颜色相同且只差 20% 透明度，动态背景下几乎看不出唱到哪行。
    // 当前行保持全亮，其余行/译文明显压暗；逐字未唱部分也相应降低。
    return {
      active: ink,
      inactive: rgba(isLightText ? 0.46 : 0.44),
      activeTranslation: rgba(isLightText ? 0.78 : 0.72),
      inactiveTranslation: rgba(isLightText ? 0.42 : 0.36),
      wordUnplayed: rgba(isLightText ? 0.34 : 0.3),
    }
  }, [ink])
}
