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
  playlist_load: true,
}

const TAG_PATTERNS: Record<string, string[]> = {
  announcement: ['[Announcement]'],
  source_test: ['[源测试]', '[LX Music SDK]'],
  player_quality: ['[播放策略]', '[音质验证]', '[音质选择]', '[用户选择音质]'],
  local_quality: ['[本地音质]'],
  play_stats: ['[听歌统计]'],
  plugin_logs: ['[在线播放]', '[在线匹配源]'],
  playlist_load: ['[歌单加载]'],
}

let initialized = false
let outputConsoleLog = console.log
let outputConsoleError = console.error
let outputConsoleWarn = console.warn

const shouldBlock = (args: unknown[]): boolean => {
  const text = args
    .map((value) => (typeof value === 'string' ? value : JSON.stringify(value)))
    .join(' ')
  for (const [category, patterns] of Object.entries(TAG_PATTERNS)) {
    if (!logFilters[category] && patterns.some((pattern) => text.includes(pattern))) return true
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

  outputConsoleLog = console.log
  outputConsoleError = console.error
  outputConsoleWarn = console.warn
  console.log = (...args: unknown[]) => {
    if (!shouldBlock(args)) outputConsoleLog(...args)
  }
  console.error = (...args: unknown[]) => {
    if (!shouldBlock(args)) outputConsoleError(...args)
  }
  console.warn = (...args: unknown[]) => {
    if (!shouldBlock(args)) outputConsoleWarn(...args)
  }
}

export const setLogFilter = async (category: string, enabled: boolean) => {
  logFilters[category] = enabled
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(logFilters))
  } catch {}
}

export const getLogFilter = (category: string): boolean => logFilters[category] ?? false
