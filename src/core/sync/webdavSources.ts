import SHA256 from 'crypto-js/sha256'
import { applySyncedUserApis, getUserApiBackupSnapshot } from '@/core/userApi'
import { mergeOrder } from './webdavPlaylistMerge'
import type { WebDAVChoice, WebDAVConflictRow } from './webdavSharedState'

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

export class WebDAVSourceScriptDamage extends Error {}

const parseBackup = (value: unknown, allowRepair = false) => {
  if (!object(value) || !Array.isArray(value.list) || !object(value.scripts)) throw new Error('自定义音源备份格式无效')
  const seen = new Set<string>()
  const shared = new Set<string>()
  const list: SourceRecord[] = []
  const scripts: Record<string, string> = Object.create(null) as Record<string, string>
  for (const item of value.list as unknown[]) {
    if (!object(item) || !safeId(item.id) || seen.has(item.id)) throw new Error('自定义音源 ID 无效或重复')
    seen.add(item.id)
    if (isShared(item)) shared.add(item.id)
    list.push(item as SourceRecord)
  }
  for (const [id, script] of Object.entries(value.scripts)) {
    if (!safeId(id)) throw new Error('自定义音源脚本格式无效')
    if (typeof script !== 'string') {
      if (!shared.has(id)) throw new Error('自定义音源脚本格式无效')
      if (!allowRepair) throw new WebDAVSourceScriptDamage('自定义音源脚本格式无效')
      continue
    }
    scripts[id] = script
  }
  return { ...value, list, scripts }
}

export const getLocalWebDAVSources = (expectStored = false, allowDamagedScripts = false) => getUserApiBackupSnapshot(true, expectStored, allowDamagedScripts)

export const prepareWebDAVSources = (input: unknown, recover?: (row: SourceRecord) => { script: string; info: SourceRecord } | undefined) => {
  const backup = parseBackup(input, !!recover)
  const rows = backup.list.filter(isShared).map(item => {
    let script = backup.scripts[item.id]
    if (typeof script === 'string') script = normalizeScript(script)
    if (typeof script !== 'string' || !/^\/\*[\s\S]+?\*\//.test(script)) {
      const fixed = recover?.(item)
      if (!fixed) throw new WebDAVSourceScriptDamage('自定义音源脚本头无效或缺少脚本')
      script = fixed.script
      backup.scripts[item.id] = script
      backup.list[backup.list.indexOf(item)] = item = fixed.info
    }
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
    if (localById.has(localId) || cloudById.has(cloudId)) pair(localId, cloudId)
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

// Only a previously paired source can prove which valid script replaces a damaged one.
export const recoverWebDAVSources = (
  input: unknown, peer: PreparedSources, mapping: WebDAVSourceMapping, cloud = false,
) => {
  let repaired = 0
  const data = prepareWebDAVSources(input, row => {
    const matches = mapping.filter(pair => (cloud ? pair.cloudId : pair.localId) === row.id)
    if (matches.length !== 1) return
    const pair = matches[0]
    const peerId = cloud ? pair.localId : pair.cloudId
    if (mapping.some(other => other !== pair && (cloud ? other.localId : other.cloudId) === peerId)) return
    const source = peer.rows.find(candidate => candidate.id === peerId)
    if (!source) return
    const info = peer.backup.list.find(candidate => candidate.id === peerId)!
    repaired++
    return { script: source.script, info: { ...row, ...commonFields(info, row.id) } }
  })
  return { data, repaired }
}

export const recoverLocalWebDAVSources = async (
  local: WebDAVSourceBackup, remote: PreparedSources, mapping: WebDAVSourceMapping, isCurrent: () => boolean,
) => {
  const result = recoverWebDAVSources(local, remote, mapping)
  if (result.repaired) {
    await applySyncedUserApis(result.data.backup as unknown as WebDAVSourceBackup, local.scripts, isCurrent)
  }
  return result
}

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
  const occupied = new Set([...Object.keys(remote.scripts), ...remote.list.map(row => row.id), ...localToCloud.values()])
  const sharedIds = new Set(cloud.map(row => row.id))
  const scripts = { ...remote.scripts }
  for (const { id } of cloud) delete scripts[id]
  const nextMapping: WebDAVSourceMapping = []
  const shared = rows.map(row => {
    const mapped = localToCloud.get(row.id)
    const cloudId = mapped !== undefined && (sharedIds.has(mapped) || !cloudRecords.has(mapped) && !own(remote.scripts, mapped))
      ? mapped : takeId(row.id, occupied, `${row.id}\0${row.script}`)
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
  if (localRows.length === cloudRows.length && localRows.every((row, index) =>
    row.script === cloudRows[index].script && pairs.cloudToLocal.get(cloudRows[index].id) === row.id)) {
    return sourceMapping(localRows, pairs)
  }
  const cloudRecords = new Map(cloudData.backup.list.map(row => [row.id, row]))
  const localRecords = new Map(before.list.map(row => [row.id, row]))
  const { cloudToLocal } = pairs
  const occupied = new Set([...Object.keys(before.scripts), ...localRecords.keys(), ...cloudToLocal.values()])
  const sharedIds = new Set(localRows.map(row => row.id))
  const scripts = { ...before.scripts }
  for (const { id } of localRows) delete scripts[id]
  const nextMapping: WebDAVSourceMapping = []
  const shared = cloudRows.map(row => {
    const mapped = cloudToLocal.get(row.id)
    const localId = mapped !== undefined && (sharedIds.has(mapped) || /^user_api_[A-Za-z0-9_-]{1,180}$/.test(mapped) &&
      !localRecords.has(mapped) && !own(before.scripts, mapped)) ? mapped : takeId(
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

export const sourceScriptDigests = () => {
  const memo = new Map<string, string>()
  return (script: string) => {
    let value = memo.get(script)
    if (!value) memo.set(script, value = digest(script))
    return value
  }
}

const validDigest = (value?: string) => !!value && /^[a-f0-9]{64}$/.test(value)

export const sourceMappingComplete = (mapping: WebDAVSourceMapping, rows: SharedWebDAVSource[]) =>
  mapping.length === rows.length && mapping.every((entry, i) => entry.localId === rows[i].id && validDigest(entry.digest))

export const withSourceDigests = (mapping: WebDAVSourceMapping, rows: SharedWebDAVSource[], hashScript: ReturnType<typeof sourceScriptDigests>): WebDAVSourceMapping => {
  const scripts = new Map(rows.map(row => [row.id, row.script]))
  return mapping.map(entry => ({ ...entry, digest: hashScript(scripts.get(entry.localId)!) }))
}

// Work in cloud IDs; the upload and local apply keep their own private records and local IDs.
export const mergeWebDAVSources = (
  local: PreparedSources,
  remote: PreparedSources,
  mapping: WebDAVSourceMapping,
  paired: ReturnType<typeof pairSources>,
  hashScript: ReturnType<typeof sourceScriptDigests>,
  choices?: ReadonlyMap<string, WebDAVChoice>,
) => {
  const conflicts: WebDAVConflictRow[] = []
  const choose = (id: string, title: string, describe: () => [string, string]): WebDAVChoice => {
    id = 'userApis:' + id
    const side = choices?.get(id)
    if (side) return side
    const [local, remote] = describe()
    conflicts.push({ id, group: 'userApis', title, local, remote })
    return 'local'
  }
  const lRecords = new Map(local.backup.list.map(row => [row.id, row]))
  const rRecords = new Map(remote.backup.list.map(row => [row.id, row]))
  const remoteIds = new Set(remote.rows.map(row => row.id))
  const reserved = new Set([...rRecords.keys(), ...Object.keys(remote.backup.scripts), ...paired.localToCloud.values()])
  const localIds = new Map<string, string>()
  const remoteIdsForBase = new Map<string, string>()
  for (const row of local.rows) {
    const prior = paired.localToCloud.get(row.id)
    const cloudId = prior !== undefined && (remoteIds.has(prior) || !rRecords.has(prior) && !own(remote.backup.scripts, prior))
      ? prior : takeId(row.id, reserved, `${row.id}\0${row.script}`)
    localIds.set(row.id, cloudId)
    if (prior !== undefined) remoteIdsForBase.set(prior, cloudId)
  }
  const L = new Map(local.rows.map(row => [localIds.get(row.id)!, row]))
  const R = new Map(remote.rows.map(row => [row.id, row]))
  const base = new Map(mapping.map(row => [remoteIdsForBase.get(row.cloudId) ?? row.cloudId, row]))
  const result = new Map<string, { row: SharedWebDAVSource, info: SourceRecord }>()
  for (const id of new Set([...base.keys(), ...L.keys(), ...R.keys()])) {
    const left = L.get(id)
    const right = R.get(id)
    if (!left && !right) continue
    const previous = base.get(id)
    const leftDigest = left && hashScript(left.script)
    const rightDigest = right && hashScript(right.script)
    let side: WebDAVChoice
    if (leftDigest === rightDigest) side = 'remote'
    else if (!previous) side = left ? 'local' : 'remote'
    else if (validDigest(previous.digest) && previous.digest === leftDigest) side = 'remote'
    else if (validDigest(previous.digest) && previous.digest === rightDigest) side = 'local'
    else side = choose(hashScript(id), `自定义音源 · ${left?.name ?? right!.name}`, () => {
      const label = (row: SharedWebDAVSource | undefined, hash?: string) => row
        ? `保留「${row.name}」 · 脚本 ${hash!.slice(0, 12)}`
        : '删除此音源'
      return [label(left, leftDigest), label(right, rightDigest)]
    })
    const selected = side === 'local' ? left : right
    if (!selected) continue
    const info = (side === 'local' ? lRecords : rRecords).get(selected.id)!
    result.set(id, { row: selected, info })
  }
  const leftOrder = [...L.keys()]
  const rightOrder = [...R.keys()]
  const label = (ids: string[]) => ids.map(id => {
    const row = result.get(id)!.row
    return `${row.name} (${id})`
  }).join('、')
  const order = mergeOrder([...base.keys()], leftOrder, rightOrder, new Set(result.keys()), (l, r) =>
    choose('order', '自定义音源顺序', () => [label(l), label(r)]))
  const scripts = { ...remote.backup.scripts }
  for (const id of remoteIds) delete scripts[id]
  const shared = order.map(id => {
    const { row, info } = result.get(id)!
    const prior = rRecords.get(id)
    scripts[id] = row.script
    return prior && R.get(id)?.script === row.script ? prior
      : { ...prior, ...commonFields(info, id), allowShowUpdateAlert: prior?.allowShowUpdateAlert ?? true }
  })
  const merged = prepareWebDAVSources({
    ...remote.backup, list: replaceSharedRows(remote.backup.list, shared), scripts,
  })
  const knownPairs = [...localIds].map(([localId, cloudId]) => ({ localId, cloudId }))
  return {
    data: merged,
    pairs: pairSources(local.rows, merged.rows, [
      ...knownPairs, ...mapping.filter(row => !localIds.has(row.localId)),
    ]),
    conflicts,
  }
}
