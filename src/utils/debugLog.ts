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

/**
 * 歌单排序取证：把列表**前 10 首**打成一行（格式 `序号.歌名-歌手@id`）。
 *
 * 为什么要打这个：同一张在线歌单在四条路径上的顺序**必须完全一致** ——
 *   ① 上游接口返回的顺序（core/songlist.getListDetailLimit）
 *   ② store 分页合并后的顺序（core/songlist.setListDetail）
 *   ③ 写进「我的列表」本地副本的顺序（core/syncSourceList）
 *   ④ 页面真正展示的顺序（SonglistDetail/MusicList）
 * 顺序一旦变了，前 10 首必然先不同，所以只打头部就够定位。
 *
 * 日志 tag 固定为 `[歌单加载]`，对应本文件 `TAG_PATTERNS.playlist_load`，
 * 可在调试面板「控制台日志开关」里单独开关。
 * ⚠️ 歌名/歌手/id 一律完整打印，不做截断。
 */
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
    `[歌单加载] ${label} 数量=${items.length}${extra ? ' ' + extra : ''} 前10=${head.join(' | ')}`
  )
}

export const setLogFilter = async (category: string, enabled: boolean) => {
  logFilters[category] = enabled
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(logFilters))
  } catch {}
}

export const getLogFilter = (category: string): boolean => logFilters[category] ?? false
