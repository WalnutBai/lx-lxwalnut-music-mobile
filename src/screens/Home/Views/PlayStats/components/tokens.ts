import { StyleSheet } from 'react-native'

import { useSheetPalette } from '@/components/common/menu/sheetKit'

export const STATS = {
  radius: 14,
  gap: 12,
  rowH: 52,
  icon: 18,
  title: 16,
  cardPad: 16,
  screenPad: 12,
  segH: 30,
  segCompactH: 24,
} as const

export const HAIR = StyleSheet.hairlineWidth

export const HEAT_ALPHA = [0, 0.25, 0.45, 0.7, 1]

export const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']

export const CHART_COLORS = [
  '#4C8DFF',
  '#43C6AC',
  '#F7B267',
  '#F4845F',
  '#B07BE0',
  '#6EC1E4',
  '#E4677E',
  '#8FD14F',
  '#9AA5B1',
]

export const SOURCE_COLORS: Record<string, string> = {
  kw: '#4C8DFF',
  kg: '#43C6AC',
  tx: '#F7B267',
  wy: '#F4845F',
  mg: '#B07BE0',
  qs: '#6EC1E4',
  local: '#8FD14F',
}

export const SOURCE_LABEL_KEY: Record<string, string> = {
  kw: 'play_stats_source_kw',
  kg: 'play_stats_source_kg',
  tx: 'play_stats_source_tx',
  wy: 'play_stats_source_wy',
  mg: 'play_stats_source_mg',
  qs: 'play_stats_source_qs',
  local: 'play_stats_source_local',
}

export const useStatsTokens = () => {
  const { ak, s, palette, bottomInset } = useSheetPalette()
  const dark = palette.isDark
  const veil = (alpha: number) => (dark ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`)
  const c = {
    sheet: palette.sheet,
    card: palette.card,
    fg: palette.fg,
    fg2: palette.fg2,
    fg3: palette.fg3,
    accent: palette.accent,
    accentFg: palette.accentFg,
    accentSoft: ak.accentSubtle,
    accentMuted: ak.accentMuted,
    danger: palette.danger,
    hair: veil(0.06),
    idle: veil(0.055),
    press: veil(0.06),
    track: veil(0.05),
    knob: veil(0.1),
    ring: dark ? 'rgba(255,255,255,.92)' : 'rgba(0,0,0,.7)',
    scrim: '#000000',
  }
  return { ak, s, c, palette, dark, bottomInset }
}
