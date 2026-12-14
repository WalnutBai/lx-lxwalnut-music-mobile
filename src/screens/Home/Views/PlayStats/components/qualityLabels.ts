import type { Message } from '@/lang'

export const LIB_QUALITY_ORDER = [
  'master',
  'atmos_plus',
  'atmos',
  'hires',
  'flac',
  '320k',
  '192k',
  '128k',
]

const LIB_QUALITY_LABEL: Record<string, string> = {
  master: 'Master',
  atmos_plus: 'Atmos+',
  atmos: 'Atmos',
  hires: 'Hi-Res',
  flac: 'Flac',
  '320k': '320K',
  '192k': '192K',
  '128k': '128K',
}

export const qualityRank = (key: string): number => {
  const index = LIB_QUALITY_ORDER.indexOf(key)
  return index === -1 ? LIB_QUALITY_ORDER.length : index
}

export const libraryQualityLabel = (key: string, t: (key: keyof Message) => string): string =>
  key === 'unknown' ? t('local_music_quality_unknown') : LIB_QUALITY_LABEL[key] ?? key.toUpperCase()
