import BackgroundTimer from 'react-native-background-timer'
import {
  getLegacyPlayStats, removeLegacyPlayStats,
  getPlayStatsMonth, savePlayStatsMonth, savePlayStatsMonths, getPlayStatsMonths, removePlayStatsMonths,
} from '@/utils/data'

type Item = LX.Player.PlayStatsItem
const SAVE_DEBOUNCE_MS = 5000
export const retentionStart = (now = Date.now()) => new Date(new Date(now).getFullYear() - 2, 0, 1).getTime()
export const statsMonth = (time: number) => {
  const d = new Date(time)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
const monthStart = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1).getTime()
export const statsMonthsInRange = (start: number, end: number) => {
  const from = Math.max(start, retentionStart())
  const until = Math.min(end, new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1).getTime())
  const months: string[] = []
  if (from >= until) return months
  const d = new Date(from)
  d.setDate(1)
  d.setHours(0, 0, 0, 0)
  while (d.getTime() < until) {
    months.push(statsMonth(d.getTime()))
    d.setMonth(d.getMonth() + 1)
  }
  return months.reverse()
}

const resident = new Map<string, Item[]>()
const dirty = new Set<string>()
const revisions = new Map<string, number>()
// Reuse the retention scan; only successful writes/deletions establish disk membership.
let storedMonths: Set<string> | null = null
let currentMonth = ''
let active: { month: string; item: Item } | null = null
let retainedYear = -1
let migrationFailed = false
let initialized = false
let revision = 0
let saveTimer: number | null = null
let queue: Promise<unknown> = Promise.resolve()

// All destructive operations and storage writes share one order; playback ticks can still update the active object.
const serial = <T>(work: () => Promise<T>): Promise<T> => {
  const next = queue.then(work)
  queue = next.catch(() => undefined)
  return next
}
const report = (error: unknown) => console.log('[PLAYER][stats]', error)
const invalidate = (month: string) => revisions.set(month, ++revision)
const notify = () => global.app_event.playStatsUpdated()
export const playStatsMonthRevision = (month: string) => revisions.get(month) ?? 0

const group = (items: Item[]) => {
  const result = new Map<string, Item[]>()
  const cutoff = retentionStart()
  for (const item of items) {
    if (!item?.id || !Number.isFinite(item.playedAt) || item.playedAt < cutoff) continue
    const month = statsMonth(item.playedAt)
    if (!result.has(month)) result.set(month, [])
    result.get(month)!.push(item)
  }
  return result
}
const newest = (items: Item[]) => items.sort((a, b) => b.playedAt - a.playedAt)

const migrate = async () => {
  const legacy = await getLegacyPlayStats()
  if (legacy === null) return
  for (const [month, items] of group(legacy)) {
    const merged = new Map(items.map(item => [item.id, item]))
    for (const item of await getPlayStatsMonth(month) ?? []) {
      const old = merged.get(item.id)
      if (!old || item.playTime >= old.playTime) merged.set(item.id, item)
    }
    const expected = newest([...merged.values()])
    await savePlayStatsMonth(month, expected)
    const stored = await getPlayStatsMonth(month)
    const byId = new Map(stored?.map(item => [item.id, item]))
    if (stored?.length !== expected.length || expected.some(item => byId.get(item.id)?.playTime !== item.playTime || byId.get(item.id)?.playedAt !== item.playedAt)) {
      throw new Error(`Playback statistics migration verification failed: ${month}`)
    }
  }
  await removeLegacyPlayStats()
}

const readMonth = async (month: string) => resident.get(month) ??
  (storedMonths && !storedMonths.has(month) ? [] : await getPlayStatsMonth(month) ?? [])
const discardUnused = () => {
  for (const month of resident.keys()) {
    if (month !== currentMonth && month !== active?.month && !dirty.has(month)) resident.delete(month)
  }
}
const persist = async () => {
  for (const month of [...dirty]) {
    const list = resident.get(month)
    if (!list) continue
    dirty.delete(month)
    try {
      await savePlayStatsMonth(month, list)
      storedMonths?.add(month)
    } catch (error) {
      storedMonths = null
      dirty.add(month)
      throw error
    }
  }
  discardUnused()
}

const prepare = async () => {
  if (!initialized) {
    try { await migrate() } catch (error) {
      migrationFailed = true
      report(error)
    }
    initialized = true
  }
  const year = new Date().getFullYear()
  if (retainedYear !== year || !storedMonths) {
    storedMonths = null
    const months = new Set(await getPlayStatsMonths())
    const cutoff = statsMonth(retentionStart())
    const expired = [...months].filter(month => month < cutoff)
    if (expired.length) {
      await removePlayStatsMonths(expired)
      for (const month of expired) {
        months.delete(month)
        resident.delete(month)
        dirty.delete(month)
        invalidate(month)
      }
      if (active && active.month < cutoff) active = null
    }
    storedMonths = months
    retainedYear = year
    if (expired.length) notify()
  }
  const month = statsMonth(Date.now())
  if (month !== currentMonth) {
    // A failed old-month save remains dirty and can be retried later.
    try { await persist() } catch (error) { report(error) }
    const list = await readMonth(month)
    resident.set(month, list)
    currentMonth = month
    discardUnused()
  }
}

export const loadPlayStats = () => serial(prepare).catch(report)
const ready = async () => {
  try { await prepare() } catch (error) { report(error) }
}

export const getPlayStatsRange = (start = retentionStart(), end = Infinity) => serial(async () => {
  await ready()
  if (migrationFailed) throw new Error('Playback statistics migration incomplete')
  const from = Math.max(start, retentionStart())
  const items: Item[] = []
  for (const month of statsMonthsInRange(from, end)) {
    for (const item of await readMonth(month)) {
      if (item.playedAt >= from && item.playedAt < end) items.push({ ...item })
    }
  }
  return newest(items)
})

export const readPlayStatsMonth = (month: string) => serial(async () => {
  await ready()
  if (migrationFailed) throw new Error('Playback statistics migration incomplete')
  if (monthStart(month) < retentionStart()) return []
  return (await readMonth(month)).map(item => ({ ...item }))
})

export const hasPlayStats = () => serial(async () => {
  await ready()
  if (migrationFailed) throw new Error('Playback statistics migration incomplete')
  for (const month of statsMonthsInRange(retentionStart(), Infinity)) {
    if ((await readMonth(month)).length) return true
  }
  return false
})

const scheduleSave = () => {
  if (saveTimer != null) return
  saveTimer = BackgroundTimer.setTimeout(() => {
    saveTimer = null
    void flushPlayStats()
  }, SAVE_DEBOUNCE_MS) as unknown as number
}
const stopSave = () => {
  if (saveTimer == null) return
  BackgroundTimer.clearTimeout(saveTimer)
  saveTimer = null
}

export const addPlayStatsItem = (item: Item, track = true) => serial(async () => {
  await ready()
  const month = statsMonth(item.playedAt)
  if (item.playedAt < retentionStart()) return null
  try {
    const list = await readMonth(month)
    resident.set(month, list)
    list.unshift(item)
    if (track) active = { item, month }
    dirty.add(month)
    invalidate(month)
    scheduleSave()
    notify()
    return item
  } catch (error) {
    report(error)
    return null
  }
})

export const markPlayStatsDirty = (item: Item) => {
  if (active?.item !== item) return
  if (active.month < statsMonth(retentionStart())) {
    scheduleSave()
    return
  }
  dirty.add(active.month)
  invalidate(active.month)
  scheduleSave()
}
export const finishPlayStatsItem = (item: Item) => {
  if (active?.item === item) {
    markPlayStatsDirty(item)
    active = null
  }
}

export const flushPlayStats = () => {
  stopSave()
  return serial(async () => {
    const changed = dirty.size > 0
    await ready()
    await persist()
    if (changed) notify()
  }).catch(report)
}

export const removePlayStatsItem = (id: string, playedAt: number) => serial(async () => {
  await ready()
  const month = statsMonth(playedAt)
  const list = await readMonth(month)
  const next = list.filter(item => item.id !== id)
  if (next.length === list.length) return
  const savedRevision = playStatsMonthRevision(month)
  try {
    await savePlayStatsMonth(month, next)
    storedMonths?.add(month)
  } catch (error) {
    storedMonths = null
    throw error
  }
  if (active?.item.id === id) active = null
  resident.set(month, next)
  if (playStatsMonthRevision(month) === savedRevision) dirty.delete(month)
  invalidate(month)
  discardUnused()
  notify()
})

export const replacePlayStats = (items: Item[]) => serial(async () => {
  await ready()
  if (migrationFailed) throw new Error('Playback statistics migration incomplete')
  const existing = new Set([...(storedMonths ?? await getPlayStatsMonths()), ...resident.keys()])
  const next = group(items.map(item => ({ ...item })))
  // Check existing touched months before overwriting any of them.
  for (const month of existing) await readMonth(month)
  for (const list of next.values()) newest(list)
  try {
    await savePlayStatsMonths(next)
    for (const month of next.keys()) storedMonths?.add(month)
  } catch (error) {
    storedMonths = null
    throw error
  }

  const applyMonth = (month: string, list: Item[]) => {
    if (active?.month === month) active = null
    dirty.delete(month)
    resident.delete(month)
    if (month === currentMonth) resident.set(month, list)
    invalidate(month)
  }

  // Reflect committed months even if removing obsolete months subsequently fails.
  for (const [month, list] of next) applyMonth(month, list)
  try {
    const obsolete = [...existing].filter(month => !next.has(month))
    await removePlayStatsMonths(obsolete)
    for (const month of obsolete) {
      storedMonths?.delete(month)
      applyMonth(month, [])
    }
  } catch (error) {
    storedMonths = null
    throw error
  } finally {
    if (!dirty.size) stopSave()
    notify()
  }
})

export const clearPlayStats = () => replacePlayStats([])
