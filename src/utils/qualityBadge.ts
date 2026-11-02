import type { BadgeType } from '@/components/common/Badge'

export const QUALITY_BADGE_TYPE: Record<string, BadgeType> = {
  master: 'master',
  atmos_plus: 'atmos_plus',
  atmos: 'atmos',
  hires: 'hires',
  flac: 'sq',
  '320k': 'hq',
  '192k': 'hq',
  '128k': 'hq',
}

export const QUALITY_BADGE_TEXT_KEY: Record<string, string> = {
  master: 'quality_lossless_master',
  atmos_plus: 'quality_lossless_atmos_plus',
  atmos: 'quality_lossless_atmos',
  hires: 'quality_lossless_24bit',
  flac: 'quality_lossless',
  '320k': 'quality_high_quality',
}

export const QUALITY_BADGE_RATE_TEXT: Record<string, string> = {
  '192k': '192k',
  '128k': '128k',
}

export const QUALITY_COLORS: Record<string, string> = {
  master: '#d32f2f',
  atmos_plus: '#9c27b0',
  atmos: '#ff9800',
  hires: '#e91e63',
  flac: '#ffc107',
  '320k': '#007aff',
  '192k': '#888888',
  '128k': '#888888',
}

export const getQualityBadgeText = (quality: string, t: (key: string) => string): string => {
  const key = QUALITY_BADGE_TEXT_KEY[quality]
  if (key) return t(key)
  const rate = QUALITY_BADGE_RATE_TEXT[quality]
  if (rate) return rate
  return quality
}
