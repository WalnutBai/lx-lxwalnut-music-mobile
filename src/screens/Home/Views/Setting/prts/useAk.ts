import { useMemo } from 'react'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'

export interface AkPalette {
  accent: string
  accentFg: string
  accentSubtle: string
  accentMuted: string
  fg: string
  fgSecondary: string
  fgMuted: string
  fgSubtle: string
  border: string
  borderStrong: string
  borderSubtle: string
  barIdle: string
  surface: string
  surface2: string
  surface3: string
  tile: string
  switchOff: string
  danger: string
  inverseBg: string
  inverseFg: string
  isDark: boolean
}

const parseRgb = (color: string): [number, number, number] | null => {
  const c = (color || '').trim()
  const rgbMatch = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(c)
  if (rgbMatch) return [Math.round(+rgbMatch[1]), Math.round(+rgbMatch[2]), Math.round(+rgbMatch[3])]
  const h = c.replace('#', '')
  const full =
    h.length === 3
      ? h
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : h
  if (full.length < 6) return null
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  if ([r, g, b].some((v) => Number.isNaN(v))) return null
  return [r, g, b]
}

const rgba = (color: string, alpha: number) => {
  const rgb = parseRgb(color)
  if (!rgb) return color
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`
}

const readableOn = (color: string) => {
  const rgb = parseRgb(color)
  if (!rgb) return '#ffffff'
  const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255
  return lum > 0.62 ? '#111417' : '#ffffff'
}

export const useAk = () => {
  const theme = useTheme()
  const { width } = useWindowSize()
  const scale = getPageScaleSoft(width)

  const s = useMemo(() => (value: number) => Math.round(value * scale), [scale])

  const ak = useMemo<AkPalette>(() => {
    const accent = theme['c-primary']
    const isDark = theme['c-primary-font'] === '#ffffff' ? true : Boolean(theme.isDark)
    return {
      accent,
      accentFg: readableOn(accent),
      accentSubtle: rgba(accent, 0.12),
      accentMuted: rgba(accent, 0.26),
      fg: theme['c-font'] ?? '#111417',
      fgSecondary: theme['c-font-label'] ?? '#3d444a',
      fgMuted: rgba(theme['c-font'] ?? '#111417', 0.72),
      fgSubtle: rgba(theme['c-font'] ?? '#111417', 0.5),
      border: rgba(theme['c-font'] ?? '#111417', 0.3),
      borderStrong: rgba(theme['c-font'] ?? '#111417', 0.5),
      borderSubtle: rgba(theme['c-font'] ?? '#111417', 0.12),
      barIdle: isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)',
      surface: isDark ? 'rgba(0,0,0,0.46)' : 'rgba(255,255,255,0.54)',
      surface2: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.46)',
      surface3: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.08)',
      tile: isDark ? 'rgba(0,0,0,0.42)' : 'rgba(255,255,255,0.50)',
      switchOff: isDark ? '#6a6f75' : '#8d8d8d',
      danger: isDark ? '#ff5c5c' : '#e5484d',
      inverseBg: isDark ? '#f2f5f8' : '#111417',
      inverseFg: isDark ? '#111417' : '#f2f5f8',
      isDark,
    }
  }, [theme])

  return { ak, s }
}
