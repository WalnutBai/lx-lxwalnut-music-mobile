import AsyncStorage from '@react-native-async-storage/async-storage'

const STORAGE_KEY = 'debug_panel_log_filters'

const logFilters: Record<string, boolean> = {
  announcement: true,
  source_test: true,
  source_test_detail: false,
  player_quality: true,
  local_quality: true,
  play_stats: true,
  plugin_logs: false,
}

const TAG_PATTERNS: Record<string, string[]> = {
  announcement: ['[Announcement]'],
  source_test: ['[源测试]', '[LX Music SDK]'],
  player_quality: ['[播放策略]', '[音质验证]', '[音质选择]', '[用户选择音质]'],
  local_quality: ['[本地音质]'],
  play_stats: ['[听歌统计]'],
  plugin_logs: ['[在线播放]', '[在线匹配源]'],
}

let initialized = false
const originalConsoleLog = console.log
const originalConsoleError = console.error
const originalConsoleWarn = console.warn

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

  console.error = (...args: any[]) => {
    if (!shouldBlock(args)) {
      originalConsoleError(...args)
    }
  }

  console.warn = (...args: any[]) => {
    if (!shouldBlock(args)) {
      originalConsoleWarn(...args)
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
