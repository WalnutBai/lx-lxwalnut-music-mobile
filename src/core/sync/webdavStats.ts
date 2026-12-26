import { webDAVSyncLog } from '@/core/webdavMusic/logger'
import settingState from '@/store/setting/state'
import * as webdav from '@/utils/webdav'
import { isValidPlayStatsItem } from '@/utils/data'
import {
  applyPlayStatsMonth, getPlayStatsSyncInventory, readPlayStatsSyncMonth, retentionStart, statsMonth,
} from '@/core/player/playStatsStore'
import { applyPlayHistory, mergePlayHistory, readPlayHistoryForSync } from '@/core/player/playHistory'
import { restoreCompatiblePlayStats } from './playHistoryCompat'
import { parseWebDAVJsonFile } from './webdavBackupFormat'
import {
  contentTarget, digest, getRecord, objectRecord, readTarget, removeRecord, saveRecord, safeWebDAVFailure, writeTarget,
  WebDAVSyncFailure, type SharedTarget, type WebDAVMode, type SharedRecord,
} from './webdavSharedState'
import type { SharedFileRead } from '@/utils/webdav'

type Item = LX.Player.PlayStatsItem
type History = LX.Player.PlayHistoryItem
type Backup = LX.ConfigFile.AllDataV3['data']
type MonthData = Item[] | null
type Pending = {
  beforeLocal: string[]
  beforeRemote: string
  planned: string[]
  plannedHash: string
  confirmed?: boolean
  applying?: { before: string; result: string }
}
type MonthRecord = { ids?: string[]; stamp?: string | number; pending?: Pending }
type HistoryRecord = { migrated?: boolean }
type Options = {
  target: SharedTarget; mode: WebDAVMode; automatic: boolean
  isCurrent: () => boolean; readLegacyBackup: () => Promise<Backup | undefined>
}
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/
const ordered = (items: Item[]) => [...items].sort((a, b) => b.playedAt - a.playedAt || a.id.localeCompare(b.id))
const ids = (items: MonthData) => items?.map(item => item.id) ?? []
const hash = (items: MonthData) => digest(items === null ? null : ordered(items))
const mapItems = (items: MonthData) => new Map((items ?? []).map(item => [item.id, item]))

// A missing month only fills a gap. Deletion requires a known record on the same side.
export const mergePlayStatsMonth = (local: MonthData, remote: MonthData, knownLocal: string[] = [], knownRemote = knownLocal): Item[] => {
  if (local === null || remote === null) return ordered(local ?? remote ?? [])
  const L = mapItems(local), R = mapItems(remote)
  const localIds = new Set(knownLocal), remoteIds = new Set(knownRemote)
  const result: Item[] = []
  for (const id of new Set([...L.keys(), ...R.keys()])) {
    const l = L.get(id), r = R.get(id)
    if ((!l && localIds.has(id)) || (!r && remoteIds.has(id))) continue
    result.push(!l ? r! : !r || l.playTime > r.playTime ? l : r)
  }
  return ordered(result)
}

const parseMonth = (file: SharedFileRead): MonthData => {
  if (file.kind === 'missing') return null
  const parsed: unknown = JSON.parse(file.body)
  if (!objectRecord(parsed) || !objectRecord(parsed.data) || !Array.isArray(parsed.data.playStats) ||
      !parsed.data.playStats.every(isValidPlayStatsItem)) throw new WebDAVSyncFailure('统计月文件格式无效')
  const byId = new Map<string, Item>()
  for (const item of parsed.data.playStats as Item[]) {
    const old = byId.get(item.id)
    if (!old || item.playTime > old.playTime) byId.set(item.id, item)
  }
  return ordered([...byId.values()])
}
const validHistory = (value: unknown): value is History[] => Array.isArray(value) && value.every(item =>
  objectRecord(item) && typeof item.id === 'string' && typeof item.playedAt === 'number' &&
  Number.isFinite(item.playedAt) && objectRecord(item.musicInfo) && typeof item.musicInfo.id === 'string')
const parseHistory = (file: SharedFileRead) => {
  if (file.kind === 'missing') return { items: null as History[] | null, migrated: false }
  const x: unknown = JSON.parse(file.body)
  if (!objectRecord(x) || !objectRecord(x.data) || !validHistory(x.data.playHistory)) {
    throw new WebDAVSyncFailure('最近播放文件格式无效')
  }
  return { items: x.data.playHistory, migrated: x.statsMigrated === true }
}
const pack = (data: object, extra?: object) => JSON.stringify({ version: '3', lastModified: Date.now(), ...extra, data })
const fromLegacy = async (readLegacyBackup: Options['readLegacyBackup']): Promise<Backup | undefined> => {
  for (const name of ['play-stats.json', 'playlists.json', 'lists.json']) {
    const file = await readTarget(contentTarget(settingState.setting, name))
    if (file.kind !== 'present') continue
    const { data } = parseWebDAVJsonFile(name, file.body)
    if (data.playStats !== undefined || data.playHistory !== undefined) return data
  }
  const backup = await readLegacyBackup()
  return backup?.playStats !== undefined || backup?.playHistory !== undefined ? backup : undefined
}
const legacyMonths = (backup?: Backup) => {
  const result = new Map<string, Item[]>()
  if (!backup) return result
  for (const item of restoreCompatiblePlayStats(backup.playStats, backup.playHistory)) {
    const month = statsMonth(item.playedAt)
    if (month < statsMonth(retentionStart())) continue
    if (!result.has(month)) result.set(month, [])
    result.get(month)!.push(item)
  }
  return result
}

// Take only edits made after the initial read; a received record is not a new local edit.
const applyLocalDelta = (before: MonthData, latest: MonthData, planned: Item[]) => {
  if (latest === null) return planned
  const old = mapItems(before), current = mapItems(latest), result = mapItems(planned)
  for (const [id] of old) if (!current.has(id)) result.delete(id)
  for (const [id, item] of current) {
    if (!old.has(id)) result.set(id, !result.has(id) || result.get(id)!.playTime < item.playTime ? item : result.get(id)!)
    else if (result.has(id) && item.playTime > old.get(id)!.playTime && item.playTime > result.get(id)!.playTime) result.set(id, item)
  }
  return ordered([...result.values()])
}
const changed = () => new WebDAVSyncFailure('统计同步目标或内容已变化，请重试')
const commit = async <T>(target: SharedTarget, previous: SharedRecord<T>, next: SharedRecord<T>) => {
  if (digest(previous) !== digest(next)) await saveRecord(target, next)
}

export const syncPlayStatsMonths = async ({ target, mode, automatic, isCurrent, readLegacyBackup }: Options): Promise<string[]> => {
  const failures: string[] = []
  const current = () => { if (!isCurrent()) throw changed() }
  const historyTarget = target
  const historyRecord = await getRecord<HistoryRecord>(historyTarget)
  let historyFile: SharedFileRead | undefined
  let cloudHistory: ReturnType<typeof parseHistory> | undefined
  try {
    historyFile = await readTarget(historyTarget)
    cloudHistory = parseHistory(historyFile)
  } catch (error) { failures.push('最近播放：' + safeWebDAVFailure(error)) }
  current()
  // Never infer completion from the mere existence of play-history.json.
  const migrated = historyRecord.mapping?.migrated || cloudHistory?.migrated
  if (!migrated && !cloudHistory) throw new WebDAVSyncFailure('无法确认旧统计迁移状态')
  const legacy = migrated ? undefined : await fromLegacy(readLegacyBackup)
  const oldMonths = legacyMonths(legacy)
  current()

  const folder = contentTarget(settingState.setting, 'play-stats').path
  const names = await webdav.listSharedFiles(folder)
  current()
  const cutoff = statsMonth(retentionStart())
  const inventory = await getPlayStatsSyncInventory()
  const allRemote = (names ?? []).map(name => name.endsWith('.json') ? name.slice(0, -5) : '').filter(month => monthPattern.test(month))
  const remoteMonths = new Set(allRemote.filter(month => month >= cutoff))
  const monthTarget = (month: string) => contentTarget(settingState.setting, 'play-stats/' + month + '.json')
  for (const expired of allRemote.filter(month => month < cutoff)) {
    try {
      current()
      await webdav.deleteExpiredStatsFile(monthTarget(expired).path, isCurrent)
      await removeRecord(monthTarget(expired))
    } catch (error) { failures.push(expired + '：' + safeWebDAVFailure(error)) }
  }
  const months = [...new Set([...Object.keys(inventory), ...remoteMonths, ...oldMonths.keys()])]
    .filter(month => monthPattern.test(month) && month >= cutoff).sort()
  const candidates: Array<{ month: string; target: SharedTarget; record: SharedRecord<MonthRecord>; file: SharedFileRead; local: Awaited<ReturnType<typeof readPlayStatsSyncMonth>>; remoteActual: MonthData; remote: MonthData; legacy: boolean }> = []
  for (const month of months) {
    try {
      current()
      const t = monthTarget(month), rec = await getRecord<MonthRecord>(t)
      if (mode === 'upload' && !inventory[month] || mode === 'download' && !remoteMonths.has(month) && !oldMonths.has(month)) continue
      const known = inventory[month]
      if (automatic && month !== statsMonth(Date.now()) && known && remoteMonths.has(month) && rec.mapping?.ids &&
          rec.mapping.stamp === known.stamp && !known.dirty && !rec.mapping.pending && rec.local === rec.remote) continue
      current()
      const file = await readTarget(t)
      current()
      const remote = parseMonth(file)
      const local = await readPlayStatsSyncMonth(month)
      // A previously completed new-format month is never repopulated from stale legacy data.
      const legacyMonth = rec.mapping?.ids === undefined ? oldMonths.get(month) : undefined
      candidates.push({ month, target: t, record: rec, file, local, remoteActual: remote, remote: remote ?? legacyMonth ?? null, legacy: remote === null && legacyMonth !== undefined })
    } catch (error) { failures.push(month + '：' + safeWebDAVFailure(error)) }
  }
  // On first/manual reads, the new-format cloud bucket is authoritative for duplicate IDs.
  const remoteBuckets = new Map<string, string>()
  for (const c of candidates) if (c.file.kind === 'present') for (const item of c.remote ?? []) {
    if (!remoteBuckets.has(item.id)) remoteBuckets.set(item.id, c.month)
  }
  const byMonth = new Map(candidates.map(c => [c.month, c]))
  const canonicalItems = new Map<string, Map<string, Item>>()
  const canonicalRequired = new Map<string, number>()
  for (const c of candidates) for (const item of [...(c.local.items ?? []), ...(c.remote ?? [])]) {
    const month = remoteBuckets.get(item.id)
    if (!month || month === c.month) continue
    let dest = canonicalItems.get(month)
    if (!dest) { dest = mapItems(byMonth.get(month)!.remote); canonicalItems.set(month, dest) }
    const canonical = dest.get(item.id)!
    const duration = Math.max(canonicalRequired.get(item.id) ?? 0, item.playTime, canonical.playTime)
    canonicalRequired.set(item.id, duration)
    if (item.playTime > canonical.playTime) dest.set(item.id, item)
  }
  for (const [month, data] of canonicalItems) byMonth.get(month)!.remote = ordered([...data.values()])
  // First materialize the canonical bucket; a failed destination must never cause a
  // higher-duration copy in another month to be removed.
  const destinationMonths = new Set([...canonicalRequired.keys()].map(id => remoteBuckets.get(id)!))
  const completedCanonical = new Set<string>()
  candidates.sort((a, b) => Number(destinationMonths.has(b.month)) - Number(destinationMonths.has(a.month)))
  let folderReady = names !== null
  let handled = 0
  for (const c of candidates) {
    const { month, target: t, record, file, local, remoteActual } = c
    try {
      current()
      const state = record.mapping ?? {}
      let knownLocal = state.ids ?? [], knownRemote = knownLocal
      const beforeRemoteHash = hash(remoteActual)
      const remote = c.remote
      let pending = mode === 'upload' || mode === 'download' ? undefined : state.pending
      if (pending) {
        if (!pending.confirmed && beforeRemoteHash !== pending.plannedHash && beforeRemoteHash !== pending.beforeRemote) {
          throw new WebDAVSyncFailure('上次写入结果尚无法确认')
        }
        if (pending.confirmed || beforeRemoteHash === pending.plannedHash) {
          knownLocal = pending.beforeLocal
          knownRemote = pending.planned
          if (pending.applying) {
            const now = hash(local.items)
            if (now === pending.applying.result) knownLocal = pending.planned
            else if (now !== pending.applying.before) throw new WebDAVSyncFailure('上次本地恢复未完成，保留当前记录')
          }
        }
      }
      const actualLocal = local.items
      let planned = mode === 'upload' ? (c.legacy ? mergePlayStatsMonth(actualLocal, remote) : actualLocal ?? [])
        : mode === 'download' ? remote ?? []
          : mergePlayStatsMonth(actualLocal, remote, knownLocal, knownRemote)
      const sameBucket = (item: Item) => !remoteBuckets.has(item.id) || remoteBuckets.get(item.id) === month
      const unresolvedDuplicates = planned.some(item => !sameBucket(item) && !completedCanonical.has(item.id))
      if (unresolvedDuplicates) throw new WebDAVSyncFailure('跨月重复记录的归属月份尚未写入，本月保留原数据')
      planned = planned.filter(item => sameBucket(item) || !completedCanonical.has(item.id))
      if (actualLocal === null && remote === null && !pending) continue
      const nextHash = hash(planned)
      const needsWrite = mode !== 'download' && (file.kind === 'missing' || nextHash !== beforeRemoteHash)
      if (needsWrite) {
        if (!folderReady) {
          await webdav.ensureSharedDirectory(folder, isCurrent)
          folderReady = true
        }
        pending = { beforeLocal: ids(actualLocal), beforeRemote: beforeRemoteHash, planned: ids(planned), plannedHash: nextHash }
        await saveRecord(t, { ...record, mapping: { ...state, pending } })
        const result = await writeTarget(t, pack({ playStats: planned }), file, isCurrent, mode === 'upload', true)
        if (result !== 'written') {
          await saveRecord(t, record)
          if (result === 'precondition_failed') await readTarget(t, true)
          throw new WebDAVSyncFailure(result === 'missing_validator' ? '云端无可用写入版本，未覆盖' : '云端已变化，请重试')
        }
        pending = { ...pending, confirmed: true }
        await saveRecord(t, { ...record, mapping: { ...state, pending } })
      }
      current()
      // Save the applying receipt before changing local content so a restart never guesses.
      const applying = pending ?? { beforeLocal: ids(actualLocal), beforeRemote: beforeRemoteHash, planned: ids(planned), plannedHash: nextHash, confirmed: true }
      const applied = await applyPlayStatsMonth(month, async latest => {
        current()
        const result = applyLocalDelta(actualLocal, latest, planned)
        const latestHash = hash(latest), resultHash = hash(result)
        if (latestHash !== resultHash) {
          await saveRecord(t, { ...record, mapping: { ...state, pending: { ...applying, applying: { before: latestHash, result: resultHash } } } })
          current()
        }
        return latest !== null && latestHash === resultHash ? latest : result
      })
      if (!applied) throw changed()
      current()
      const localHash = hash(applied.items)
      const remoteHash = needsWrite ? nextHash : beforeRemoteHash
      const remoteIds = needsWrite ? ids(planned) : ids(remoteActual)
      const complete: SharedRecord<MonthRecord> = { local: localHash, remote: remoteHash,
        mapping: { ids: remoteIds, stamp: localHash === remoteHash ? applied.stamp : undefined } }
      await commit(t, pending ? { ...record, mapping: { ...state, pending } } : record, complete)
      const actualRemote = needsWrite ? planned : remoteActual ?? []
      const appliedById = destinationMonths.has(month) ? mapItems(applied.items) : undefined
      for (const item of actualRemote) {
        if (remoteBuckets.get(item.id) !== month || !canonicalRequired.has(item.id)) continue
        if (item.playTime >= canonicalRequired.get(item.id)! &&
            (appliedById?.get(item.id)?.playTime ?? -1) >= canonicalRequired.get(item.id)!) completedCanonical.add(item.id)
      }
      handled++
    } catch (error) { failures.push(month + '：' + safeWebDAVFailure(error)) }
  }
  if (mode === 'download' && !handled && !cloudHistory?.items && !legacy?.playHistory) failures.push('云端未找到听歌统计备份')

  if (historyFile && cloudHistory) {
    try {
      current()
      const local = await readPlayHistoryForSync()
      if (!validHistory(local)) throw new WebDAVSyncFailure('本地最近播放数据无效')
      const remote = cloudHistory.items ?? (validHistory(legacy?.playHistory) ? legacy!.playHistory! : null)
      const planned = mode === 'upload' ? mergePlayHistory(local, !migrated && cloudHistory.items === null ? remote ?? [] : []) : mode === 'download'
        ? (remote === null ? null : mergePlayHistory(remote)) : mergePlayHistory(local, remote ?? [])
      if (planned !== null) {
        const applied = await applyPlayHistory(planned, local, mode === 'download', isCurrent)
        current()
        const markMigrated = !!migrated || (mode === 'sync' && !failures.length)
        const remoteHash = digest(cloudHistory.items)
        if (mode !== 'download' && (digest(applied) !== remoteHash || markMigrated !== cloudHistory.migrated)) {
          const result = await writeTarget(historyTarget, pack({ playHistory: applied }, { statsMigrated: markMigrated || undefined }),
            historyFile, isCurrent, mode === 'upload')
          if (result !== 'written') {
            if (result === 'precondition_failed') await readTarget(historyTarget, true)
            throw new WebDAVSyncFailure('最近播放写入失败，请重试')
          }
        }
        current()
        await commit(historyTarget, historyRecord, {
          local: digest(applied), remote: mode === 'download' ? remoteHash : digest(applied),
          mapping: { migrated: markMigrated },
        })
      }
    } catch (error) { failures.push('最近播放：' + safeWebDAVFailure(error)) }
  }
  webDAVSyncLog.info(`event=stats_sync status=complete mode=${mode} months=${months.length} processed=${handled} failures=${failures.length}`)
  return failures
}
