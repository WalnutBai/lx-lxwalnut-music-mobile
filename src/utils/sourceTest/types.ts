export interface SourceKeywords {
  kw: string
  kg: string
  tx: string
  wy: string
  mg: string
}

export interface TestResult {
  source: string
  name: string
  delay: number | null
  maxQuality: string | null
  status: 'pending' | 'testing' | 'success' | 'failed'
  message: string
  searchedSong: string
  warnings?: string[]
  encryptedWarnings?: string[]
  pluginBugIssues?: string[]
  typeDowngradeWarnings?: string[]
  permissionWarnings?: string[]
  progress?: string
  fullResults?: Record<string, { passed: boolean; actual: string; encrypted?: boolean; format?: string; category?: 'error' | 'warn' }>
  fullStats?: { pass: number; warn: number; error: number }
}

export interface TestSettings {
  intervalSeconds: string
  qualityIntervalSeconds: string
  testTimeoutSeconds: string
  qualityTimeoutSeconds: string
  showErrors: boolean
  showDowngrades: boolean
  testMode: 'single' | 'full'
  testSpeed: 'serial' | 'parallel'
}

export type TestMode = 'single' | 'full'
export type TestSpeed = 'serial' | 'parallel'

export interface QualityResult {
  success: boolean
  url?: string
  error?: string
  time: number
  actualFormat?: string
  suspected?: string
  encrypted?: boolean
  encryptedExt?: string
  actualQuality?: string
  actualSize?: number
  expectedSize?: number
}

export interface SingleSourceTestResult {
  delay: number | null
  maxQuality: string | null
  message: string
  success: boolean
  searchedSong: string
  fullResults?: TestResult['fullResults']
  fullStats?: TestResult['fullStats']
  warnings?: string[]
  encryptedWarnings?: string[]
  pluginBugIssues?: string[]
  typeDowngradeWarnings?: string[]
  permissionWarnings?: string[]
}
