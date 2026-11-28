import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '@/utils/log'
import type { SearchMode, TestMode, TestResult } from './types'

const HISTORY_STORAGE_KEY = 'lx_music_source_test_history'

const HISTORY_LIMIT = 50

const HISTORY_LOG_LIMIT = 20_000

export type HistoryKind = 'full' | 'single'

interface HistoryStats {
  sources: number
  success: number
  failed: number
  pass: number
  downgrade: number
  warn: number
  error: number
}

export interface SourceTestHistoryRecord {
  id: string
  time: number
  kind: HistoryKind
  title: string
  coverage: string[]
  testMode: TestMode
  searchMode: SearchMode
  stats: HistoryStats
  results: TestResult[]
  log: string
}

const summarize = (results: TestResult[]): HistoryStats => {
  const stats: HistoryStats = {
    sources: results.length,
    success: 0,
    failed: 0,
    pass: 0,
    downgrade: 0,
    warn: 0,
    error: 0,
  }
  for (const result of results) {
    if (result.status === 'success') stats.success++
    else if (result.status === 'failed') stats.failed++
    if (!result.fullStats) continue
    stats.pass += result.fullStats.pass
    stats.downgrade += result.fullStats.downgrade
    stats.warn += result.fullStats.warn
    stats.error += result.fullStats.error
  }
  return stats
}

const sanitizeResults = (results: TestResult[]): TestResult[] =>
  results.map((result) => ({
    ...result,
    status: result.status === 'testing' || result.status === 'pending' ? 'failed' : result.status,
    progress: undefined,
  }))

export const loadSourceTestHistory = async (): Promise<SourceTestHistoryRecord[]> => {
  try {
    const saved = await AsyncStorage.getItem(HISTORY_STORAGE_KEY)
    if (!saved) return []
    const list = JSON.parse(saved)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export const appendSourceTestHistory = async (record: {
  kind: HistoryKind
  title: string
  coverage: string[]
  testMode: TestMode
  searchMode: SearchMode
  results: TestResult[]
  log: string
}): Promise<SourceTestHistoryRecord[]> => {
  const item: SourceTestHistoryRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    time: Date.now(),
    kind: record.kind,
    title: record.title,
    coverage: record.coverage,
    testMode: record.testMode,
    searchMode: record.searchMode,
    stats: summarize(record.results),
    results: sanitizeResults(record.results),
    log: (record.log || '').slice(-HISTORY_LOG_LIMIT),
  }

  try {
    const list = await loadSourceTestHistory()
    const next = [item, ...list].slice(0, HISTORY_LIMIT)
    await AsyncStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next))
    return next
  } catch (error) {
    log.error(
      `APP source_test_history_save_failed stage=storage reason=${error instanceof Error ? error.message : String(error)}`
    )
    return []
  }
}

export const clearSourceTestHistory = async () => {
  try {
    await AsyncStorage.removeItem(HISTORY_STORAGE_KEY)
  } catch (error) {
    log.error(
      `APP source_test_history_clear_failed stage=storage reason=${error instanceof Error ? error.message : String(error)}`
    )
  }
}
