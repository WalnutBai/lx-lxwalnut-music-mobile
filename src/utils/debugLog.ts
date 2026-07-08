import AsyncStorage from '@react-native-async-storage/async-storage'

const STORAGE_KEY = 'debug_panel_log_filters'

const logFilters: Record<string, boolean> = {
  announcement: true,
  source_test: true,
  player_quality: true,
}

const TAG_PATTERNS: Record<string, string[]> = {
  announcement: ['[Announcement]'],
  source_test: ['[源测试]'],
  player_quality: ['[播放策略]', '[音质验证]', '[音质选择]', '[用户选择音质]', '[LX Music SDK]'],
}

let initialized = false
const originalConsoleLog = console.log

const shouldBlock = (args: any[]): boolean => {
  const text = args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')
  for (const [category, patterns] of Object.entries(TAG_PATTERNS)) {
    if (!logFilters[category] && patterns.some(p => text.includes(p))) {
      return true
    }
  }
  return false
}

export const initLogFilter = async () => {
  if (initialized) return
  initialized = true

  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY)
    if (saved) Object.assign(logFilters, JSON.parse(saved))
  } catch {}

  console.log = (...args: any[]) => {
    if (!shouldBlock(args)) {
      originalConsoleLog(...args)
    }
  }
}

export const setLogFilter = async (category: string, enabled: boolean) => {
  logFilters[category] = enabled
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(logFilters))
  } catch {}
}

export const getLogFilter = (category: string): boolean => {
  return logFilters[category] ?? false
}
