import AsyncStorage from '@react-native-async-storage/async-storage'

const STORAGE_KEY = 'debug_panel_log_filters'

const logFilters: Record<string, boolean> = {
  source_test: true,
  source_test_detail: false,
  player_quality: true,
  local_quality: true,
  play_stats: true,
  plugin_logs: false,
  playlist_load: true,
  lyric: true,
}

const TAG_PATTERNS: Record<string, string[]> = {
  source_test: ['[TEST]'],
  player_quality: ['[PLAYER][quality'],
  local_quality: ['[LOCAL][quality'],
  play_stats: ['[PLAYER][stats]'],
  plugin_logs: ['[PLAYER][online'],
  playlist_load: ['[LIST][load]'],
  lyric: ['[LYRIC]'],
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

export const reloadLogFilters = async () => {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY)
    if (saved) Object.assign(logFilters, JSON.parse(saved))
  } catch {}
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

export const logListHead = (
  label: string,
  list: readonly { id?: string; name?: string; singer?: string }[] | null | undefined,
  extra = ''
) => {
  const items = list ?? []
  const head = items
    .slice(0, 10)
    .map(
      (item, index) => `${index + 1}.${item?.name ?? ''}-${item?.singer ?? ''}@${item?.id ?? ''}`
    )
  console.log(
    `[LIST][load] ${label} count=${items.length}${extra ? ' ' + extra : ''} top10=${head.join(' | ')}`
  )
}

export const setLogFilter = async (category: string, enabled: boolean) => {
  logFilters[category] = enabled
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(logFilters))
  } catch {}
}

export const getLogFilter = (category: string): boolean => logFilters[category] ?? false
