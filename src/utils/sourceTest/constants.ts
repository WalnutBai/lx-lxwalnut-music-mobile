import type { ResultBucket, SourceKeywords, TestSettings } from './types'

export const sources = [
  { id: 'kw', name: '酷我' },
  { id: 'kg', name: '酷狗' },
  { id: 'tx', name: 'QQ' },
  { id: 'wy', name: '网易' },
  { id: 'mg', name: '咪咕' },
  { id: 'qs', name: '汽水' },
] as const

export type SourceId = (typeof sources)[number]['id']

export const SOURCE_IGNORED_QUALITIES: Partial<Record<SourceId, readonly string[]>> = {
  mg: ['master', 'atmos_plus', 'atmos'],
  qs: ['atmos_plus'],
}

export const qualityLevels = [
  'master',
  'atmos_plus',
  'atmos',
  'hires',
  'flac',
  '320k',
  '128k',
] as const

export const getSourceLogTag = (sourceId: SourceId): string =>
  sourceId === 'tx' ? 'QQ' : sourceId.toUpperCase()

export const qualityPriority: Record<string, number> = {
  master: 7,
  atmos_plus: 6,
  atmos: 5,
  hires: 4,
  flac: 3,
  '320k': 2,
  '128k': 1,
  unknown: 0,
}

const RESULT_BUCKETS: readonly ResultBucket[] = ['pass', 'downgrade', 'warn', 'error'] as const

export const BUCKET_PRIORITY: readonly ResultBucket[] = RESULT_BUCKETS

export const LOSSLESS_TIERS = new Set(['master', 'atmos_plus', 'atmos', 'hires', 'flac'])

export const LOSSY_FORMATS = new Set(['mp3', 'aac', 'm4a', 'ogg', 'wma', 'opus'])

export const NON_AUDIO_FORMATS = new Set([
  'html',
  'htm',
  'json',
  'xml',
  'txt',
  'js',
  'css',
  'php',
  'asp',
  'aspx',
  'jsp',
])

export const STORAGE_KEY = 'lx_music_source_test_keywords'
export const SETTINGS_STORAGE_KEY = 'lx_music_source_test_settings'
export const ID_STORAGE_KEY = 'lx_music_source_test_ids'
export const RATE_LIMIT_ERROR_KEYWORDS = [
  '请求频率超限',
  '频率超限',
  'too many requests',
  'rate limit',
  '请求过于频繁',
]

export const SIZE_ERROR_MB = 0.05

export const QUALITY_LABELS: Record<string, string> = {
  master: 'Master',
  atmos_plus: 'Atmos+',
  atmos: 'Atmos',
  hires: 'Hi-Res',
  flac: 'FLAC',
  '320k': '320K',
  '192k': '192K',
  '128k': '128K',
}

export const getQualityLabel = (quality: string): string => QUALITY_LABELS[quality] || quality

export const QUALITY_COLORS: Record<string, string> = {
  master: '#d32f2f',
  atmos_plus: '#9c27b0',
  atmos: '#ff9800',
  hires: '#e91e63',
  flac: '#ffc107',
  '320k': '#007aff',
  '128k': '#888888',
}

export const DEFAULT_KEYWORDS: SourceKeywords = {
  kw: '晴天',
  kg: '晴天',
  tx: '晴天',
  wy: '再也没有',
  mg: '晴天',
  qs: 'Baby 贾斯汀比伯',
}

export const DEFAULT_SETTINGS: TestSettings = {
  intervalSeconds: '0',
  qualityIntervalSeconds: '0',
  testTimeoutSeconds: '20',
  qualityTimeoutSeconds: '5',
  testMode: 'single',
  testSpeed: 'parallel',
  searchMode: 'name',
  testRule: 'ignore',
}

export const parseTimeoutMs = (value: string, fallback: number): number => {
  const seconds = parseInt(value)
  return (isNaN(seconds) || seconds <= 0 ? fallback : seconds) * 1000
}

export const parseIntervalMs = (value: string): number => {
  const seconds = parseInt(value)
  return (isNaN(seconds) ? 0 : seconds) * 1000
}
