export interface SourceKeywords {
  kw: string
  kg: string
  tx: string
  wy: string
  mg: string
  qs: string
}

export type ResultBucket = 'pass' | 'downgrade' | 'warn' | 'error'

export type QualityFailureReason =
  | 'rate-limit'
  | 'api'
  | 'url-invalid'
  | 'no-size'
  | 'no-metadata'
  | 'permission'
  | 'anti-theft'
  | 'not-audio'
  | 'unplayable'
  | 'no-match'
  | 'mismatch'
  | 'unknown'

export interface FullResultEntry {
  passed: boolean
  actual: string
  bucketTexts?: Partial<Record<ResultBucket, string>>
  format?: string
  encrypted?: boolean
  bucket: ResultBucket
  buckets: ResultBucket[]
  unavailable?: boolean
}

export interface FullStats {
  pass: number
  downgrade: number
  warn: number
  error: number
  unavailable: number
}

export interface TestResult {
  source: string
  name: string
  delay: number | null
  maxQuality: string | null
  status: 'pending' | 'testing' | 'success' | 'failed'
  message: string
  searchedSong: string
  searchNote?: string
  warnings?: string[]
  encryptedWarnings?: string[]
  pluginBugIssues?: string[]
  typeDowngradeWarnings?: string[]
  permissionWarnings?: string[]
  progress?: string
  fullResults?: Record<string, FullResultEntry>
  fullStats?: FullStats
}

export interface TestSettings {
  intervalSeconds: string
  qualityIntervalSeconds: string
  testTimeoutSeconds: string
  qualityTimeoutSeconds: string
  testMode: TestMode
  testSpeed: TestSpeed
  searchMode: SearchMode
  testRule: TestRule
}

export type TestMode = 'single' | 'full'
export type TestSpeed = 'serial' | 'parallel'
export type SearchMode = 'name' | 'id'
export type TestRule = 'ignore' | 'all'

export interface QualityResult {
  success: boolean
  url?: string
  error?: string
  time: number
  actualFormat?: string
  reason?: QualityFailureReason
  suspected?: string
  encrypted?: boolean
  encryptedExt?: string
  actualQuality?: string
  matchedQuality?: string | null
  unplayableReason?: string | null
  actualSize?: number
  expectedSize?: number
}

export interface SingleSourceTestResult {
  delay: number | null
  maxQuality: string | null
  message: string
  success: boolean
  searchedSong: string
  searchNote?: string
  fullResults?: TestResult['fullResults']
  fullStats?: TestResult['fullStats']
  warnings?: string[]
  encryptedWarnings?: string[]
  pluginBugIssues?: string[]
  typeDowngradeWarnings?: string[]
  permissionWarnings?: string[]
}
