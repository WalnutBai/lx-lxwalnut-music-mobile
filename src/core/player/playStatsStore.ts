import BackgroundTimer from 'react-native-background-timer'
import { getData } from '@/plugins/storage'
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
// Local change stamps live with the existing WebDAV records, independent of the current target.
const CHANGE_KEY = '@webdav_sync_v2_stats_changes'
type Stamp = string | number
let changeStamps: Record<string, Stamp> | undefined
const newStamp = () => Date.now().toString(36) + ':' + Math.random().toString(36).slice(2)
const getChangeStamps = async () => {
  if (changeStamps) return changeStamps
  try {
    const saved = await getData<Record<string, Stamp>>(CHANGE_KEY, true)
    if (saved !== null && (!saved || typeof saved !== 'object' || Array.isArray(saved) ||
        Object.values(saved).some(value => typeof value !== 'string' && typeof value !== 'number'))) throw new Error('invalid sync stamps')
    changeStamps = saved ?? {}
  } catch {
    // The bookkeeping is disposable. Invalidate previous skips without blocking local recording.
    changeStamps = Object.fromEntries([...(storedMonths ?? []), ...dirty].map(month => [month, newStamp()]))
  }
  return changeStamps
}
const saveLocalMonths = async (months: Map<string, Item[]>) => {
  if (!months.size) return
  const next = { ...await getChangeStamps() }
  for (const month of months.keys()) next[month] = newStamp()
  for (const month of Object.keys(next)) if (month < statsMonth(retentionStart())) delete next[month]
  // The same storage batch records changed data and its stamp; a restart cannot miss the change.
  await savePlayStatsMonths(months, [CHANGE_KEY, next])
  changeStamps = next
}
const scheduleSync = (months: string[], immediate = false) => global.app_event.webdavSyncChanged('playStats', months, immediate)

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
      await saveLocalMonths(new Map([[month, list]]))
      storedMonths?.add(month)
      scheduleSync([month])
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

export const removePlayStatsItem = (id: string, playedAt: number, storedMonth?: string) => serial(async () => {
  await ready()
  const month = storedMonth ?? statsMonth(playedAt)
  const list = await readMonth(month)
  const next = list.filter(item => item.id !== id)
  if (next.length === list.length) return
  const savedRevision = playStatsMonthRevision(month)
  try {
    await saveLocalMonths(new Map([[month, next]]))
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
  scheduleSync([month], true)
})

export const replacePlayStats = (items: Item[]) => serial(async () => {
  await ready()
  if (migrationFailed) throw new Error('Playback statistics migration incomplete')
  const existing = new Set([...(storedMonths ?? await getPlayStatsMonths()), ...dirty])
  if (active) existing.add(active.month)
  const next = group(items.map(item => ({ ...item })))
  // Check existing touched months before overwriting any of them.
  for (const month of existing) {
    await readMonth(month)
    if (!next.has(month)) next.set(month, [])
  }
  for (const list of next.values()) newest(list)
  try {
    await saveLocalMonths(next)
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

  // Full local restore is an explicit replacement; absent prior months become valid empty months.
  for (const [month, list] of next) applyMonth(month, list)
  if (!dirty.size) stopSave()
  notify()
  if (next.size) scheduleSync([...next.keys()], true)
})

export const clearPlayStats = () => replacePlayStats([])

export const getPlayStatsSyncInventory = () => serial(async () => {
  await ready()
  if (!storedMonths) throw new Error('Playback statistics inventory unavailable')
  if (migrationFailed) throw new Error('Playback statistics migration incomplete')
  const stamps = await getChangeStamps()
  const months = new Set([...(storedMonths ?? await getPlayStatsMonths()), ...dirty])
  if (active) months.add(active.month)
  return Object.fromEntries([...months].map(month => [month, { stamp: stamps[month] ?? 0, dirty: dirty.has(month) }]))
})

const readActualMonth = async (month: string): Promise<Item[] | null> => {
  if (!storedMonths?.has(month) && !dirty.has(month) && active?.month !== month) return null
  return (await readMonth(month)).map(item => ({ ...item }))
}
export const readPlayStatsSyncMonth = (month: string) => serial(async () => {
  await ready()
  if (!storedMonths) throw new Error('Playback statistics inventory unavailable')
  if (migrationFailed) throw new Error('Playback statistics migration incomplete')
  return { items: await readActualMonth(month), stamp: (await getChangeStamps())[month] ?? 0, dirty: dirty.has(month) }
})

// Network waits stay outside this queue; compute the final list against the latest local data.
export const applyPlayStatsMonth = (month: string, decide: (latest: Item[] | null) => Promise<Item[] | undefined>) => serial(async () => {
  await ready()
  if (!storedMonths) throw new Error('Playback statistics inventory unavailable')
  if (migrationFailed) throw new Error('Playback statistics migration incomplete')
  const current = await readActualMonth(month)
  const selected = await decide(current)
  if (!selected) return undefined
  const items = newest(selected.map(item => ({ ...item })))
  const activeItem = active?.month === month ? active.item : undefined
  const activeMatch = activeItem && items.find(item => item.id === activeItem.id)
  if (activeMatch && activeItem) activeMatch.playTime = Math.max(activeMatch.playTime, activeItem.playTime)
  if (current !== null && JSON.stringify(newest([...current])) === JSON.stringify(items)) return { items, stamp: (await getChangeStamps())[month] ?? 0 }
  const before = playStatsMonthRevision(month)
  try {
    await saveLocalMonths(new Map([[month, items]]))
    storedMonths?.add(month)
  } catch (error) {
    storedMonths = null
    throw error
  }
  if (activeItem && active?.item === activeItem) {
    if (!activeMatch) active = null
    else {
      const time = Math.max(activeItem.playTime, activeMatch.playTime)
      Object.assign(activeItem, activeMatch, { playTime: time })
      items[items.indexOf(activeMatch)] = activeItem
    }
  }
  resident.set(month, items)
  const changedWhileWriting = activeMatch && activeItem && (playStatsMonthRevision(month) !== before || activeItem.playTime !== activeMatch.playTime)
  if (changedWhileWriting) {
    dirty.add(month)
    scheduleSave()
    scheduleSync([month])
  } else dirty.delete(month)
  invalidate(month)
  discardUnused()
  notify()
  return { items: items.map(item => ({ ...item })), stamp: (await getChangeStamps())[month] ?? 0 }
})

