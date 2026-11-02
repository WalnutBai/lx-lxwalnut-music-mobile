type StatsItem = LX.Player.PlayStatsItem

export interface StatsSummary {
  totalSec: number
  playCount: number
  activeDays: number
  distinctSongs: number
}

export interface TopItem {
  key: string
  name: string
  extra: string
  count: number
  totalSec: number
  sample: StatsItem
}

export interface HabitStats {
  bucketSecs: number[]
  bucketCounts: number[]
  topBucket: number
  longestStreak: number
  activeDays: number
  daysElapsed: number
  activeAvgSec: number
  activeRatio: number
}

export interface HeatmapDay {
  ts: number
  dateKey: string
  sec: number
  count: number
  level: number
  future: boolean
}

export interface HeatmapData {
  weeks: HeatmapDay[][]
  maxSec: number
  totalSec: number
}

export interface CalendarMonth {
  year: number
  month: number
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
  items: StatsItem[]
}

export interface LibraryFormatStat {
  key: string
  label: string
  count: number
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

const DAY_MS = 86400000

export const getDateKey = (ts: number): string => {
  const d = new Date(ts)
  const m = d.getMonth() + 1
  const day = d.getDate()
  return `${d.getFullYear()}-${m < 10 ? '0' : ''}${m}-${day < 10 ? '0' : ''}${day}`
}

export const getDayStart = (ts: number): number => {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export const getWeekStart = (ts: number): number => {
  const d = new Date(getDayStart(ts))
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

const songKey = (i: StatsItem): string => i.fingerprint || `${i.source}_${i.musicId}`

const normalizeName = (s: string): string => s.trim().replace(/\s+/g, ' ')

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
      b = {
        key: k,
        name: nameFn(i),
        extra: extraFn(i),
        count: 0,
        totalSec: 0,
        sample: i,
        lastAt: 0,
      }
      map.set(k, b)
    }
    b.count++
    b.totalSec += i.playTime || 0
    if (i.playedAt > b.lastAt) {
      b.lastAt = i.playedAt
      if (i.musicInfo || !b.sample.musicInfo) b.sample = i
    }
  }
  return [...map.values()]
}

const toTopItems = (buckets: Bucket[], by: 'count' | 'time', limit: number): TopItem[] => {
  const sorted = buckets.sort((a, b) =>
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

const splitSingers = (singer: string): string[] => {
  if (!singer) return []
  return singer
    .split(/[、,，/&＆;；]|\sfeat\.?\s|\sft\.?\s/i)
    .map((s) => normalizeName(s))
    .filter(Boolean)
}

export const buildTopSongs = (
  items: StatsItem[],
  by: 'count' | 'time' = 'count',
  limit = 10
): TopItem[] =>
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

export const buildTopArtists = (
  items: StatsItem[],
  by: 'count' | 'time' = 'count',
  limit = 10
): TopItem[] => {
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

export const buildTopAlbums = (
  items: StatsItem[],
  by: 'count' | 'time' = 'count',
  limit = 10
): TopItem[] =>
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

export const buildTopSources = (
  items: StatsItem[],
  by: 'count' | 'time' = 'time',
  limit = 10
): TopItem[] =>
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
  now = Date.now()
): HabitStats => {
  const bucketSecs = [0, 0, 0, 0]
  const bucketCounts = [0, 0, 0, 0]
  const dayMap = new Map<number, number>()

  for (const i of monthItems) {
    const d = new Date(i.playedAt)
    const b = bucketOfHour(d.getHours())
    bucketSecs[b] += i.playTime || 0
    bucketCounts[b]++
    const ds = getDayStart(i.playedAt)
    dayMap.set(ds, (dayMap.get(ds) ?? 0) + (i.playTime || 0))
  }

  let topBucket = -1
  let topSec = 0
  for (let b = 0; b < 4; b++) {
    if (bucketSecs[b] > topSec) {
      topSec = bucketSecs[b]
      topBucket = b
    }
  }

  const [monthStart, monthEnd] = getMonthRange(year, month)
  const limitTs = Math.min(monthEnd, getDayStart(now) + DAY_MS)
  let longestStreak = 0
  let streak = 0
  let daysElapsed = 0
  for (let ts = monthStart; ts < limitTs; ts += DAY_MS) {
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

const levelOf = (sec: number, max: number): number => {
  if (sec <= 0) return 0
  if (max <= 0) return 0
  const r = sec / max
  if (r <= 0.25) return 1
  if (r <= 0.5) return 2
  if (r <= 0.75) return 3
  return 4
}

const buildDayMap = (list: StatsItem[]): Map<number, { sec: number; count: number }> => {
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
  const dayMap = buildDayMap(list)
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

export const buildCalendarMonth = (
  list: StatsItem[],
  year: number,
  month: number
): CalendarMonth => {
  const [start, end] = getMonthRange(year, month)
  const dayMap = buildDayMap(filterByRange(list, start, end))

  const daysInMonth = new Date(year, month + 1, 0).getDate()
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

export const buildDayDetail = (list: StatsItem[], dayStartTs: number): DayDetail => {
  const end = dayStartTs + DAY_MS
  const items = list
    .filter((i) => i.playedAt >= dayStartTs && i.playedAt < end)
    .sort((a, b) => b.playedAt - a.playedAt)
  let totalSec = 0
  for (const i of items) totalSec += i.playTime || 0
  return { dateKey: getDateKey(dayStartTs), totalSec, count: items.length, items }
}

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

const LOSSLESS_EXTS = new Set([
  'flac',
  'ape',
  'wav',
  'alac',
  'aiff',
  'aif',
  'dsf',
  'dff',
  'wv',
  'tta',
])

const qualityBucket = (song: LibrarySongLike): string => {
  const ext = extOf(song.path)
  if (LOSSLESS_EXTS.has(ext)) {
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
    .map(([key, v]) => ({
      key,
      label: key.toUpperCase(),
      count: v.count,
      size: v.size,
      ratio: v.count / total,
    }))
    .sort((a, b) => b.count - a.count)

  const qualities: LibraryFormatStat[] = [...qMap.entries()]
    .map(([key, v]) => ({ key, label: key, count: v.count, size: v.size, ratio: v.count / total }))
    .sort((a, b) => QUALITY_ORDER.indexOf(a.key) - QUALITY_ORDER.indexOf(b.key))

  return { songCount: songs.length, totalSize, totalDuration, formats, qualities }
}
