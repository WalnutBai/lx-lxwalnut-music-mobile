import SHA256 from 'crypto-js/sha256'
import { applySyncedUserApis, getUserApiBackupSnapshot } from '@/core/userApi'

type SourceInfo = LX.UserApi.UserApiInfo
export type WebDAVSourceBackup = NonNullable<LX.ConfigFile.AllDataV3['data']['userApis']>
export type WebDAVSourceMapping = Array<{ localId: string; cloudId: string; digest?: string }>
export interface SharedWebDAVSource {
  id: string
  name: string
  script: string
}
type SourceRecord = Record<string, unknown> & { id: string }

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const own = (value: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(value, key)
const safeId = (id: unknown): id is string =>
  typeof id === 'string' && !!id && !['__proto__', 'constructor', 'prototype'].includes(id)
const normalizeScript = (script: string) => script.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
const digest = (script: string) => SHA256(script).toString()
const isShared = (source: Record<string, unknown>) =>
  source.type == null || source.type === 'lx' || source.type === 'lxmusic' || source.type === 'lx-music'
const stringValue = (value: unknown) => typeof value === 'string' ? value : ''

const parseBackup = (value: unknown) => {
  if (!object(value) || !Array.isArray(value.list) || !object(value.scripts)) throw new Error('自定义音源备份格式无效')
  const seen = new Set<string>()
  const list: SourceRecord[] = []
  const scripts: Record<string, string> = Object.create(null) as Record<string, string>
  for (const [id, script] of Object.entries(value.scripts)) {
    if (!safeId(id) || typeof script !== 'string') throw new Error('自定义音源脚本格式无效')
    scripts[id] = script
  }
  for (const item of value.list as unknown[]) {
    if (!object(item) || !safeId(item.id) || seen.has(item.id)) throw new Error('自定义音源 ID 无效或重复')
    if (isShared(item) && !own(scripts, item.id)) throw new Error('自定义音源备份缺少脚本')
    seen.add(item.id)
    list.push(item as SourceRecord)
  }
  return { ...value, list, scripts }
}

export const getLocalWebDAVSources = getUserApiBackupSnapshot

export const prepareWebDAVSources = (input: unknown) => {
  const backup = parseBackup(input)
  const rows = backup.list.filter(isShared).map(item => {
    const script = normalizeScript(backup.scripts[item.id])
    if (!/^\/\*[\s\S]+?\*\//.test(script)) throw new Error('自定义音源脚本头无效')
    return { id: item.id, name: stringValue(item.name) || item.id, script }
  })
  return { backup, rows }
}
type PreparedSources = ReturnType<typeof prepareWebDAVSources>

export function pairSources(local: SharedWebDAVSource[], cloud: SharedWebDAVSource[], mapping: WebDAVSourceMapping) {
  const localById = new Map(local.map(row => [row.id, row]))
  const cloudById = new Map(cloud.map(row => [row.id, row]))
  const localToCloud = new Map<string, string>()
  const cloudToLocal = new Map<string, string>()
  const pair = (localId: string, cloudId: string) => {
    if (localToCloud.has(localId) || cloudToLocal.has(cloudId)) return
    localToCloud.set(localId, cloudId)
    cloudToLocal.set(cloudId, localId)
  }
  for (const { localId, cloudId } of mapping) {
    if (localById.has(localId) && cloudById.has(cloudId)) pair(localId, cloudId)
  }
  for (const row of local) {
    if (cloudById.get(row.id)?.script === row.script) pair(row.id, row.id)
  }
  const groupUnused = (rows: SharedWebDAVSource[], used: Map<string, string>) => {
    const byScript = new Map<string, SharedWebDAVSource[]>()
    for (const row of rows) {
      if (used.has(row.id)) continue
      const matches = byScript.get(row.script)
      if (matches) matches.push(row)
      else byScript.set(row.script, [row])
    }
    return byScript
  }
  const localByScript = groupUnused(local, localToCloud)
  const cloudByScript = groupUnused(cloud, cloudToLocal)
  let ambiguous = false
  for (const [script, localMatches] of localByScript) {
    const cloudMatches = cloudByScript.get(script)
    if (!cloudMatches) continue
    if (localMatches.length === 1 && cloudMatches.length === 1) pair(localMatches[0].id, cloudMatches[0].id)
    else ambiguous = true
  }
  return { localToCloud, cloudToLocal, ambiguous }
}

export const sourceMapping = (rows: SharedWebDAVSource[], { localToCloud }: ReturnType<typeof pairSources>): WebDAVSourceMapping =>
  rows.flatMap(({ id }) => {
    const cloudId = localToCloud.get(id)
    return cloudId === undefined ? [] : [{ localId: id, cloudId }]
  })

function takeId(candidate: string, occupied: Set<string>, seed: string) {
  let id = candidate
  if (occupied.has(id)) {
    const stem = `user_api_sync_${digest(seed).slice(0, 24)}`
    id = stem
    let serial = 1
    while (occupied.has(id)) id = `${stem}_${serial++}`
  }
  occupied.add(id)
  return id
}

const commonFields = (row: SourceRecord, id: string): Omit<SourceInfo, 'allowShowUpdateAlert'> => ({
  id,
  name: stringValue(row.name) || id,
  description: stringValue(row.description),
  author: stringValue(row.author),
  homepage: stringValue(row.homepage),
  version: stringValue(row.version),
})

function replaceSharedRows(list: SourceRecord[], shared: SourceRecord[]) {
  let index = 0
  return [
    ...list.flatMap(row => isShared(row) ? shared.slice(index, ++index) : [row]),
    ...shared.slice(index),
  ]
}

export const buildWebDAVSourceUpload = (
  localData: PreparedSources, remoteData: PreparedSources, { localToCloud }: ReturnType<typeof pairSources>
): { data: WebDAVSourceBackup; mapping: WebDAVSourceMapping } => {
  const { rows } = localData
  const localRecords = new Map(localData.backup.list.map(row => [row.id, row]))
  const { backup: remote, rows: cloud } = remoteData
  const cloudRecords = new Map(remote.list.map(row => [row.id, row]))
  const occupied = new Set([...Object.keys(remote.scripts), ...remote.list.map(row => row.id)])
  const scripts = { ...remote.scripts }
  for (const { id } of cloud) delete scripts[id]
  const nextMapping: WebDAVSourceMapping = []
  const shared = rows.map(row => {
    const cloudId = localToCloud.get(row.id) ?? takeId(row.id, occupied, `${row.id}\0${row.script}`)
    scripts[cloudId] = row.script
    nextMapping.push({ localId: row.id, cloudId })
    const priorRow = cloudRecords.get(cloudId)
    return { ...priorRow, ...commonFields(localRecords.get(row.id)!, cloudId), allowShowUpdateAlert: priorRow?.allowShowUpdateAlert ?? true }
  })
  const list = replaceSharedRows(remote.list, shared)
  return { data: { ...remote, list: list as unknown as SourceInfo[], scripts }, mapping: nextMapping }
}

export const applyWebDAVSourceDownload = async (
  localData: PreparedSources, cloudData: PreparedSources, pairs: ReturnType<typeof pairSources>, isCurrent?: () => boolean
): Promise<WebDAVSourceMapping> => {
  const { backup: before, rows: localRows } = localData
  const cloudRows = cloudData.rows
  if (localRows.length === cloudRows.length && localRows.every((row, index) => row.script === cloudRows[index].script)) {
    return sourceMapping(localRows, pairs)
  }
  const cloudRecords = new Map(cloudData.backup.list.map(row => [row.id, row]))
  const localRecords = new Map(before.list.map(row => [row.id, row]))
  const { cloudToLocal } = pairs
  const occupied = new Set([...Object.keys(before.scripts), ...localRecords.keys()])
  const scripts = { ...before.scripts }
  for (const { id } of localRows) delete scripts[id]
  const nextMapping: WebDAVSourceMapping = []
  const shared = cloudRows.map(row => {
    const localId = cloudToLocal.get(row.id) ?? takeId(
      /^user_api_[A-Za-z0-9_-]{1,180}$/.test(row.id) ? row.id : `user_api_sync_${digest(row.id).slice(0, 24)}`,
      occupied, `${row.id}\0${row.script}`)
    const existing = localRecords.get(localId)
    const unchanged = existing && normalizeScript(before.scripts[localId]) === row.script
    scripts[localId] = unchanged ? before.scripts[localId] : row.script
    nextMapping.push({ localId, cloudId: row.id })
    if (unchanged) return existing
    return { ...existing, ...commonFields(cloudRecords.get(row.id)!, localId), allowShowUpdateAlert: existing?.allowShowUpdateAlert ?? true }
  })
  const list = replaceSharedRows(before.list, shared)
  await applySyncedUserApis(
    { list: list as unknown as SourceInfo[], scripts },
    before.scripts,
    isCurrent
  )
  return nextMapping
}
