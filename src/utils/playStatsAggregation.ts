/**
 * 听歌统计聚合计算 —— 全部为无副作用纯函数
 * UI 侧用 useMemo(依赖) 缓存结果，依赖不变不重算
 */

type StatsItem = LX.Player.PlayStatsItem

// ────────────────────────────── 类型 ──────────────────────────────

export interface StatsSummary {
  /** 累计收听秒数 */
  totalSec: number
  /** 播放次数 */
  playCount: number
  /** 有收听记录的天数 */
  activeDays: number
  /** 不同歌曲数 */
  distinctSongs: number
}

export interface TopItem {
  key: string
  name: string
  /** 副标题，如歌曲的歌手名 */
  extra: string
  count: number
  totalSec: number
  /** 该分组内最近一条记录，用于取封面/播放 */
  sample: StatsItem
}

export interface HabitStats {
  /** 4 个时段的收听秒数：凌晨0-5 / 上午6-11 / 下午12-17 / 夜晚18-23 */
  bucketSecs: number[]
  bucketCounts: number[]
  /** 收听最多的时段下标，无数据为 -1 */
  topBucket: number
  /** 本月最长连续收听天数 */
  longestStreak: number
  /** 本月活跃天数 */
  activeDays: number
  /** 本月已过去的天数（当月为止） */
  daysElapsed: number
  /** 活跃日平均收听秒数 */
  activeAvgSec: number
  /** 活跃比例 0~1 */
  activeRatio: number
}

export interface HeatmapDay {
  /** 当天 00:00 时间戳 */
  ts: number
  dateKey: string
  sec: number
  count: number
  /** 热度等级 0~4 */
  level: number
  /** 是否为未来日期（占位） */
  future: boolean
}

export interface HeatmapData {
  /** 每列一周，每周 7 天（周一 → 周日） */
  weeks: HeatmapDay[][]
  maxSec: number
  totalSec: number
}

export interface CalendarMonth {
  year: number
  /** 0 基 */
  month: number
  /** 完整网格，前后补 null 对齐星期 */
  cells: Array<HeatmapDay | null>
  maxSec: number
  totalSec: number
  totalCount: number
  activeDays: number
}

export interface DayDetail {
  dateKey: string
  totalSec: number
  count: number
  /** 按播放时间降序（最新播放在最上方） */
  items: StatsItem[]
}

export interface LibraryFormatStat {
  key: string
  label: string
  count: number
  /** 字节 */
  size: number
  ratio: number
}

export interface LibraryAnalysis {
  songCount: number
  totalSize: number
  totalDuration: number
  formats: LibraryFormatStat[]
  qualities: LibraryFormatStat[]
}

// ────────────────────────────── 基础工具 ──────────────────────────────

const DAY_MS = 86400000

export const getDateKey = (ts: number): string => {
  const d = new Date(ts)
  const m = d.getMonth() + 1
  const day = d.getDate()
  return `${d.getFullYear()}-${m < 10 ? '0' : ''}${m}-${day < 10 ? '0' : ''}${day}`
}

/** 当天 00:00 的时间戳 */
export const getDayStart = (ts: number): number => {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** 周一为一周起点，返回该周周一 00:00 */
export const getWeekStart = (ts: number): number => {
  const d = new Date(getDayStart(ts))
  // getDay(): 0=周日
  const offset = (d.getDay() + 6) % 7
  return d.getTime() - offset * DAY_MS
}

export const getMonthRange = (year: number, month: number): [number, number] => {
  const start = new Date(year, month, 1, 0, 0, 0, 0).getTime()
  const end = new Date(year, month + 1, 1, 0, 0, 0, 0).getTime()
  return [start, end]
}

export const filterByRange = (list: StatsItem[], start: number, end: number): StatsItem[] =>
  list.filter((i) => i.playedAt >= start && i.playedAt < end)

export interface DurationUnits {
  h: string
  m: string
  s: string
}

const DEFAULT_UNITS: DurationUnits = { h: '小时', m: '分', s: '秒' }

/** 秒 → 「x 小时 y 分」/「y 分 z 秒」 */
export const formatDuration = (sec: number, units: DurationUnits = DEFAULT_UNITS): string => {
  if (!sec || sec < 0) return `0 ${units.m}`
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (h > 0) return m > 0 ? `${h} ${units.h} ${m} ${units.m}` : `${h} ${units.h}`
  if (m > 0) return `${m} ${units.m}`
  return `${Math.floor(sec)} ${units.s}`
}

export const formatShortDuration = (sec: number): string => {
  if (!sec || sec < 0) return '0m'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (h > 0) return `${h}h${m > 0 ? `${m}m` : ''}`
  if (sec < 60) return `${Math.floor(sec)}s`
  return `${m}m`
}

export const formatSize = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`
}

export const formatClock = (ts: number): string => {
  const d = new Date(ts)
  const h = d.getHours()
  const m = d.getMinutes()
  return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`
}

/** 统一的歌曲聚合 key：优先指纹，回退 source+id */
const songKey = (i: StatsItem): string => i.fingerprint || `${i.source}_${i.musicId}`

const normalizeName = (s: string): string => s.trim().replace(/\s+/g, ' ')

// ────────────────────────────── 概览 ──────────────────────────────

export const buildSummary = (items: StatsItem[]): StatsSummary => {
  let totalSec = 0
  const days = new Set<string>()
  const songs = new Set<string>()
  for (const i of items) {
    totalSec += i.playTime || 0
    days.add(getDateKey(i.playedAt))
    songs.add(songKey(i))
  }
  return {
    totalSec,
    playCount: items.length,
    activeDays: days.size,
    distinctSongs: songs.size,
  }
}

// ────────────────────────────── TOP 榜单 ──────────────────────────────

interface Bucket {
  key: string
  name: string
  extra: string
  count: number
  totalSec: number
  sample: StatsItem
  lastAt: number
}

const groupBy = (
  items: StatsItem[],
  keyFn: (i: StatsItem) => string | null,
  nameFn: (i: StatsItem) => string,
  extraFn: (i: StatsItem) => string
): Bucket[] => {
  const map = new Map<string, Bucket>()
  for (const i of items) {
    const k = keyFn(i)
    if (!k) continue
    let b = map.get(k)
    if (!b) {
      b = { key: k, name: nameFn(i), extra: extraFn(i), count: 0, totalSec: 0, sample: i, lastAt: 0 }
      map.set(k, b)
    }
    b.count++
    b.totalSec += i.playTime || 0
    if (i.playedAt > b.lastAt) {
      b.lastAt = i.playedAt
      // 优先保留带 musicInfo 的样本，便于点击播放
      if (i.musicInfo || !b.sample.musicInfo) b.sample = i
    }
  }
  return [...map.values()]
}

const toTopItems = (buckets: Bucket[], by: 'count' | 'time' | 'none', limit: number): TopItem[] => {
  const sorted = by === 'none' ? buckets : buckets.sort((a, b) =>
    by === 'count'
      ? b.count - a.count || b.totalSec - a.totalSec
      : b.totalSec - a.totalSec || b.count - a.count
  )
  return sorted.slice(0, limit).map((b) => ({
    key: b.key,
    name: b.name,
    extra: b.extra,
    count: b.count,
    totalSec: b.totalSec,
    sample: b.sample,
  }))
}

/** 歌手拆分：「A、B」「A/B」「A & B」都拆开分别计数 */
const splitSingers = (singer: string): string[] => {
  if (!singer) return []
  return singer
    .split(/[、,，/&＆;；]|\sfeat\.?\s|\sft\.?\s/i)
    .map((s) => normalizeName(s))
    .filter(Boolean)
}

export const buildTopSongs = (items: StatsItem[], by: 'count' | 'time' | 'none' = 'count', limit = 10): TopItem[] =>
  toTopItems(
    groupBy(
      items,
      (i) => songKey(i),
      (i) => i.name || '未知歌曲',
      (i) => i.singer || '未知歌手'
    ),
    by,
    limit
  )

export const buildTopArtists = (items: StatsItem[], by: 'count' | 'time' | 'none' = 'count', limit = 10): TopItem[] => {
  const map = new Map<string, Bucket>()
  for (const i of items) {
    const names = splitSingers(i.singer)
    if (!names.length) continue
    for (const n of names) {
      const k = n.toLowerCase()
      let b = map.get(k)
      if (!b) {
        b = { key: k, name: n, extra: '', count: 0, totalSec: 0, sample: i, lastAt: 0 }
        map.set(k, b)
      }
      b.count++
      b.totalSec += i.playTime || 0
      if (i.playedAt > b.lastAt) {
        b.lastAt = i.playedAt
        if (i.musicInfo || !b.sample.musicInfo) b.sample = i
      }
    }
  }
  return toTopItems([...map.values()], by, limit)
}

export const buildTopAlbums = (items: StatsItem[], by: 'count' | 'time' | 'none' = 'count', limit = 10): TopItem[] =>
  toTopItems(
    groupBy(
      items,
      (i) => (i.album ? `${normalizeName(i.album).toLowerCase()}` : null),
      (i) => normalizeName(i.album),
      (i) => i.singer || ''
    ),
    by,
    limit
  )

/**
 * 曲风字段在 lx-x 音乐元数据中不存在，这里用「音源偏好」替代。
 * name 返回音源代码（如 kw / wy），由 UI 层做 i18n 映射。
 */
export const buildTopSources = (items: StatsItem[], by: 'count' | 'time' | 'none' = 'time', limit = 10): TopItem[] =>
  toTopItems(
    groupBy(
      items,
      (i) => i.source || null,
      (i) => i.source,
      () => ''
    ),
    by,
    limit
  )

// ────────────────────────────── 听歌习惯 ──────────────────────────────

const bucketOfHour = (h: number): number => {
  if (h < 6) return 0
  if (h < 12) return 1
  if (h < 18) return 2
  return 3
}

export const buildHabits = (
  monthItems: StatsItem[],
  year: number,
  month: number,
  now = Date.now(),
  range?: [number, number]
): HabitStats => {
  const { bucketSecs, bucketCounts, dayMap } = collectHabits(monthItems)
  return habitsFromDays(bucketSecs, bucketCounts, dayMap, now, range ?? getMonthRange(year, month))
}

const collectHabits = (items: StatsItem[]) => {
  const bucketSecs = [0, 0, 0, 0]
  const bucketCounts = [0, 0, 0, 0]
  const dayMap = new Map<number, number>()
  for (const i of items) {
    const d = new Date(i.playedAt)
    const b = bucketOfHour(d.getHours())
    bucketSecs[b] += i.playTime || 0
    bucketCounts[b]++
    const ds = getDayStart(i.playedAt)
    dayMap.set(ds, (dayMap.get(ds) ?? 0) + (i.playTime || 0))
  }

  return { bucketSecs, bucketCounts, dayMap }
}

const habitsFromDays = (
  bucketSecs: number[], bucketCounts: number[], dayMap: Map<number, number>,
  now: number, [rangeStart, rangeEnd]: [number, number]
): HabitStats => {
  let topBucket = -1
  let topSec = 0
  for (let b = 0; b < 4; b++) {
    if (bucketSecs[b] > topSec) {
      topSec = bucketSecs[b]
      topBucket = b
    }
  }

  const limitTs = Math.min(rangeEnd, getDayStart(now) + DAY_MS)
  let longestStreak = 0
  let streak = 0
  let daysElapsed = 0
  for (let ts = rangeStart; ts < limitTs; ts += DAY_MS) {
    daysElapsed++
    if (dayMap.has(getDayStart(ts))) {
      streak++
      if (streak > longestStreak) longestStreak = streak
    } else {
      streak = 0
    }
  }

  const activeDays = dayMap.size
  let totalSec = 0
  for (const v of dayMap.values()) totalSec += v

  return {
    bucketSecs,
    bucketCounts,
    topBucket,
    longestStreak,
    activeDays,
    daysElapsed: Math.max(daysElapsed, 1),
    activeAvgSec: activeDays ? Math.round(totalSec / activeDays) : 0,
    activeRatio: daysElapsed ? activeDays / Math.max(daysElapsed, 1) : 0,
  }
}

// ────────────────────────────── 热力图 ──────────────────────────────

const levelOf = (sec: number, max: number): number => {
  if (sec <= 0) return 0
  if (max <= 0) return 0
  const r = sec / max
  if (r <= 0.25) return 1
  if (r <= 0.5) return 2
  if (r <= 0.75) return 3
  return 4
}

/** 按天累计（秒数 + 次数） */
export const buildDayMap = (list: StatsItem[]): Map<number, { sec: number; count: number }> => {
  const map = new Map<number, { sec: number; count: number }>()
  for (const i of list) {
    const ds = getDayStart(i.playedAt)
    let v = map.get(ds)
    if (!v) {
      v = { sec: 0, count: 0 }
      map.set(ds, v)
    }
    v.sec += i.playTime || 0
    v.count++
  }
  return map
}

export const buildHeatmap = (list: StatsItem[], weekCount = 8, now = Date.now()): HeatmapData => {
  return heatmapFromDays(buildDayMap(list), weekCount, now)
}

export const heatmapFromDays = (dayMap: ReturnType<typeof buildDayMap>, weekCount = 8, now = Date.now()): HeatmapData => {
  const todayStart = getDayStart(now)
  const thisWeekStart = getWeekStart(now)
  const firstWeekStart = thisWeekStart - (weekCount - 1) * 7 * DAY_MS

  const weeks: HeatmapDay[][] = []
  let maxSec = 0
  let totalSec = 0

  for (let w = 0; w < weekCount; w++) {
    const week: HeatmapDay[] = []
    for (let d = 0; d < 7; d++) {
      const ts = firstWeekStart + (w * 7 + d) * DAY_MS
      const v = dayMap.get(ts)
      const sec = v?.sec ?? 0
      if (sec > maxSec) maxSec = sec
      totalSec += sec
      week.push({
        ts,
        dateKey: getDateKey(ts),
        sec,
        count: v?.count ?? 0,
        level: 0,
        future: ts > todayStart,
      })
    }
    weeks.push(week)
  }
  for (const week of weeks) for (const day of week) day.level = levelOf(day.sec, maxSec)

  return { weeks, maxSec, totalSec }
}

// ────────────────────────────── 日历 ──────────────────────────────

// A received record belongs to its stored month even when the device's timezone
// places its original timestamp just outside that month's calendar.
const bucketTime = (time: number, start: number, end: number) => Math.max(start, Math.min(end - 1, time))
export const buildCalendarMonth = (list: StatsItem[], year: number, month: number, storedBucket = false): CalendarMonth => {
  const [start, end] = getMonthRange(year, month)
  const dayMap = buildDayMap(storedBucket ? list.map(item => ({ ...item, playedAt: bucketTime(item.playedAt, start, end) })) : filterByRange(list, start, end))

  const daysInMonth = new Date(year, month + 1, 0).getDate()
  // 周一起始的前置空格
  const leading = (new Date(year, month, 1).getDay() + 6) % 7

  let maxSec = 0
  let totalSec = 0
  let totalCount = 0
  const todayStart = getDayStart(Date.now())

  const days: HeatmapDay[] = []
  for (let d = 1; d <= daysInMonth; d++) {
    const ts = new Date(year, month, d, 0, 0, 0, 0).getTime()
    const v = dayMap.get(ts)
    const sec = v?.sec ?? 0
    if (sec > maxSec) maxSec = sec
    totalSec += sec
    totalCount += v?.count ?? 0
    days.push({
      ts,
      dateKey: getDateKey(ts),
      sec,
      count: v?.count ?? 0,
      level: 0,
      future: ts > todayStart,
    })
  }
  for (const day of days) day.level = levelOf(day.sec, maxSec)

  const cells: Array<HeatmapDay | null> = []
  for (let i = 0; i < leading; i++) cells.push(null)
  cells.push(...days)
  while (cells.length % 7 !== 0) cells.push(null)

  return {
    year,
    month,
    cells,
    maxSec,
    totalSec,
    totalCount,
    activeDays: dayMap.size,
  }
}

export const buildDayDetail = (list: StatsItem[], dayStartTs: number, bucket?: [number, number]): DayDetail => {
  const end = dayStartTs + DAY_MS
  // 降序：最新播放（如 12:00）排最上方，旧的（如 10:00）往后排
  const items = list
    .filter((i) => { const time = bucket ? bucketTime(i.playedAt, bucket[0], bucket[1]) : i.playedAt; return time >= dayStartTs && time < end })
    .sort((a, b) => b.playedAt - a.playedAt)
  let totalSec = 0
  for (const i of items) totalSec += i.playTime || 0
  return { dateKey: getDateKey(dayStartTs), totalSec, count: items.length, items }
}

// ────────────────────────────── 最近播放 ──────────────────────────────

/**
 * 最近播放：按 playedAt 降序，且把「连续重播的同一首歌」合并为一条、累计收听时长。
 * 采集器每播满一次阈值就新建一条记录（playStats.ts），同一首歌连续重播会拆成多批；
 * 展示层在此合并相邻条目：合并键 = 平台+歌曲ID（source+musicId），同平台同曲才累计时长，
 * 不同平台播放的相同歌曲各算各的。playTime 累加、playedAt 取最新、maxTime 取最大。
 * 只影响本视图，日历/排行仍按原始逐次记录统计。
 */
export const getRecentPlays = (list: StatsItem[], limit = 20): StatsItem[] => {
  const sorted = [...list].sort((a, b) => b.playedAt - a.playedAt)
  const merged: StatsItem[] = []
  for (const raw of sorted) {
    const key = `${raw.source}_${raw.musicId}`
    const prev = merged[merged.length - 1]
    const prevKey = prev ? `${prev.source}_${prev.musicId}` : ''
    if (prev && key && prevKey === key) {
      prev.playTime += raw.playTime || 0
      prev.maxTime = Math.max(prev.maxTime || 0, raw.maxTime || 0)
      prev.playedAt = Math.max(prev.playedAt, raw.playedAt)
      continue
    }
    merged.push({ ...raw })
  }
  return merged.slice(0, limit)
}

// Aggregate a month once, then combine only its derived data with other months.
export const summarizeStatsMonth = (items: StatsItem[]) => {
  const habits = collectHabits(items)
  return {
    artists: buildTopArtists(items, 'none', Infinity),
    albums: buildTopAlbums(items, 'none', Infinity),
    songs: buildTopSongs(items, 'none', Infinity),
    sources: buildTopSources(items, 'none', Infinity),
    days: buildDayMap(items),
    bucketSecs: habits.bucketSecs,
    bucketCounts: habits.bucketCounts,
  }
}
export type StatsMonthSummary = ReturnType<typeof summarizeStatsMonth>

export const combineTopItems = (groups: TopItem[][], by: 'time' | 'count', limit: number) => {
  const buckets = new Map<string, Bucket>()
  for (const group of groups) for (const item of group) {
    const existing = buckets.get(item.key)
    if (!existing) {
      buckets.set(item.key, { ...item, lastAt: item.sample.playedAt })
    } else {
      existing.totalSec += item.totalSec
      existing.count += item.count
      if (item.sample.playedAt > existing.lastAt) {
        existing.sample = item.sample
        existing.lastAt = item.sample.playedAt
        existing.name = item.name
        existing.extra = item.extra
      }
    }
  }
  // Original grouping inserts each key at its newest occurrence.
  return toTopItems([...buckets.values()], by, limit)
}
export const combineStatsMonths = (months: StatsMonthSummary[], now: number, range: [number, number]) => {
  const days = new Map<number, number>()
  const songs = new Set<string>()
  const bucketSecs = [0, 0, 0, 0]
  const bucketCounts = [0, 0, 0, 0]
  let totalSec = 0
  let playCount = 0
  for (const month of months) {
    for (const song of month.songs) songs.add(song.key)
    for (const [day, value] of month.days) {
      days.set(day, (days.get(day) ?? 0) + value.sec)
      totalSec += value.sec
      playCount += value.count
    }
    for (let i = 0; i < 4; i++) {
      bucketSecs[i] += month.bucketSecs[i]
      bucketCounts[i] += month.bucketCounts[i]
    }
  }
  return {
    summary: { totalSec, playCount, activeDays: days.size, distinctSongs: songs.size },
    habits: habitsFromDays(bucketSecs, bucketCounts, days, now, range),
    favoriteItems: [
      combineTopItems(months.map(m => m.artists), 'count', 1)[0],
      combineTopItems(months.map(m => m.songs), 'count', 1)[0],
      combineTopItems(months.map(m => m.albums), 'count', 1)[0],
    ],
    topSources: combineTopItems(months.map(m => m.sources), 'time', 7),
    rankTime: combineTopItems(months.map(m => m.songs), 'time', 10),
    rankCount: combineTopItems(months.map(m => m.songs), 'count', 10),
  }
}

// ────────────────────────────── 曲库分析 ──────────────────────────────

interface LibrarySongLike {
  path: string
  size: number
  duration: number
}

const extOf = (path: string): string => {
  const idx = path.lastIndexOf('.')
  if (idx < 0 || idx === path.length - 1) return '未知'
  return path.slice(idx + 1).toLowerCase()
}

const LOSSLESS_EXTS = new Set(['flac', 'ape', 'wav', 'alac', 'aiff', 'aif', 'dsf', 'dff', 'wv', 'tta'])

/** 根据文件体积与时长反推平均码率，划分音质档 */
const qualityBucket = (song: LibrarySongLike): string => {
  const ext = extOf(song.path)
  if (LOSSLESS_EXTS.has(ext)) {
    // 24bit 无损体积远大于 16bit：>1500kbps 视为 Hi-Res
    const kbps = song.duration > 0 ? (song.size * 8) / song.duration / 1000 : 0
    return kbps > 1500 ? 'hires' : 'lossless'
  }
  const kbps = song.duration > 0 ? (song.size * 8) / song.duration / 1000 : 0
  if (kbps <= 0) return 'unknown'
  if (kbps >= 280) return '320k'
  if (kbps >= 176) return '192k'
  if (kbps >= 112) return '128k'
  return 'low'
}

const QUALITY_ORDER = ['hires', 'lossless', '320k', '192k', '128k', 'low', 'unknown']

export const buildLibraryAnalysis = (songs: LibrarySongLike[]): LibraryAnalysis => {
  let totalSize = 0
  let totalDuration = 0
  const fmtMap = new Map<string, { count: number; size: number }>()
  const qMap = new Map<string, { count: number; size: number }>()

  for (const s of songs) {
    const size = s.size || 0
    totalSize += size
    totalDuration += s.duration || 0

    const ext = extOf(s.path)
    let f = fmtMap.get(ext)
    if (!f) {
      f = { count: 0, size: 0 }
      fmtMap.set(ext, f)
    }
    f.count++
    f.size += size

    const q = qualityBucket(s)
    let qv = qMap.get(q)
    if (!qv) {
      qv = { count: 0, size: 0 }
      qMap.set(q, qv)
    }
    qv.count++
    qv.size += size
  }

  const total = songs.length || 1
  const formats: LibraryFormatStat[] = [...fmtMap.entries()]
    .map(([key, v]) => ({ key, label: key.toUpperCase(), count: v.count, size: v.size, ratio: v.count / total }))
    .sort((a, b) => b.count - a.count)

  // label 返回档位 key，由 UI 层做 i18n 映射
  const qualities: LibraryFormatStat[] = [...qMap.entries()]
    .map(([key, v]) => ({ key, label: key, count: v.count, size: v.size, ratio: v.count / total }))
    .sort((a, b) => QUALITY_ORDER.indexOf(a.key) - QUALITY_ORDER.indexOf(b.key))

  return { songCount: songs.length, totalSize, totalDuration, formats, qualities }
}
