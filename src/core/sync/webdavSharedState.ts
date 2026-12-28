import { webDAVSyncLog } from '@/core/webdavMusic/logger'
import CryptoJS from 'crypto-js'
import { getData, removeData, saveData } from '@/plugins/storage'
import {
  readSharedFile,
  writeSharedFile,
  type SharedFilePresent,
  type SharedFileRead,
} from '@/utils/webdav'
import type { PendingPlaylistWrite, PlaylistBase, AppliedPlaylistWrite } from './webdavPlaylistMerge'
import type { WebDAVSettingScope } from './syncHelpers'

export type WebDAVChoice = 'local' | 'remote'
export type WebDAVMode = 'sync' | 'upload' | 'download' | 'resolve' | 'inspect'
export type WebDAVResourceSummary = {
  kind: 'resources'
  resourceCount: number
  themeCount?: number
  fields: Array<{ key: string; value: string }>
  examples: string[]
}
export type WebDAVSourceSummary = { kind: 'sources'; count: number; examples: string[] }
export type WebDAVPlaylistSummary = {
  kind: 'playlists'
  defaultCount: number
  loveCount: number
  userListCount: number
  userTrackCount: number
}
export type WebDAVConflictValue = string | WebDAVResourceSummary | WebDAVSourceSummary | WebDAVPlaylistSummary
export interface WebDAVConflictRow {
  id: string
  title: string
  local: WebDAVConflictValue
  remote: WebDAVConflictValue
  localMissing?: boolean
  remoteMissing?: boolean
  group?: string
  playlistUnit?: string
  playlistTitle?: string
  hint?: string
}
export interface SharedRecord<T = unknown> {
  local?: string
  remote?: string
  base?: PlaylistBase
  playlistHash?: string
  pending?: PendingPlaylistWrite
  applied?: AppliedPlaylistWrite
  applying?: boolean
  mapping?: T
  settingScope?: WebDAVSettingScope
  conflicts?: WebDAVConflictRow[]
  fence?: string
}
export const localPlaylistBase = (record: SharedRecord) => record.applied?.base ?? record.pending?.beforeLocal ?? record.base
export type StoredSourceMapping = unknown[] | { base: unknown[]; pending?: { before: unknown[] } }
export const hadStoredSources = (mapping?: StoredSourceMapping) =>
  Array.isArray(mapping) ? !!mapping.length : !!(mapping?.base.length || mapping?.pending?.before.length)
export const objectRecord = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x)

const stable = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stable)
  if (!objectRecord(value)) return value
  return Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, stable(value[key])]))
}

export const digest = (value: unknown) => CryptoJS.SHA256(JSON.stringify(stable(value)) ?? '').toString()
export const contentTarget = (settings: LX.AppSetting, name: string) => {
  const folder = (settings['sync.webdav.path'] || '/LX_Music/').trim().split('/').filter(Boolean).join('/')
  const path = folder ? `/${folder}/${name}` : `/${name}`
  const server = String(settings['sync.webdav.url']).trim().replace(/\/+$/, '')
  return { path, key: digest([server, settings['sync.webdav.username'], path]) }
}
export type SharedTarget = ReturnType<typeof contentTarget>
const recordKey = (target: SharedTarget, unit = '') => `@webdav_sync_v2_${target.key}_${unit}`
export const getRecord = async <T = unknown>(target: SharedTarget, unit?: string) =>
  (await getData<SharedRecord<T>>(recordKey(target, unit), true)) ?? {}
export const saveRecord = <T>(target: SharedTarget, data: SharedRecord<T>, unit?: string) =>
  saveData(recordKey(target, unit), data)
export const removeRecord = (target: SharedTarget, unit?: string) => removeData(recordKey(target, unit))

const reads = new Map<string, SharedFilePresent>()
const keep = (target: SharedTarget, value: SharedFileRead) => {
  reads.delete(target.key)
  if (value.kind !== 'present') return
  if (reads.size >= 12) {
    const first = reads.keys().next()
    if (!first.done) reads.delete(first.value)
  }
  reads.set(target.key, value)
}
export const clearSharedReads = () => reads.clear()
export const canReuseSharedRead = (target: SharedTarget, previous: SharedFileRead) =>
  previous.kind === 'missing' ? !reads.has(target.key) : reads.get(target.key) === previous
export const readTarget = async (target: SharedTarget, refresh = false) => {
  const result = await readSharedFile(target.path, { cached: reads.get(target.key), refresh })
  keep(target, result)
  return result
}
export const writeTarget = async (target: SharedTarget, body: string, current: SharedFileRead, isCurrent?: () => boolean | Promise<boolean>, allowUnconditional = false, parentReady = false) => {
  const result = await writeSharedFile(target.path, body, current, isCurrent, allowUnconditional, parentReady).catch(error => {
    if (reads.get(target.key) === current) reads.delete(target.key)
    throw error
  })
  if (result.kind === 'written') keep(target, result.current)
  else if (result.kind === 'precondition_failed') reads.delete(target.key)
  const name = target.path.slice(target.path.lastIndexOf('/') + 1)
  const file = /^\d{4}-\d{2}\.json$/.test(name) ? 'play-stats-month' :
    ['playlists.json', 'user_apis.json', 'cookies.json', 'settings.json', 'themes.zip', 'images.zip', 'play-history.json'].includes(name) ? name : 'other'
  webDAVSyncLog.info(`event=cloud_write status=${result.kind} file=${file}`)
  return result.kind
}

export const decideSharedDirection = (record: SharedRecord, present: boolean, local: string, remote: string, localEmpty: boolean) => {
  if (!present) return record.remote === undefined ? 'upload' : 'conflict'
  if (local === remote) return 'equal'
  if (record.local === undefined || record.remote === undefined) return localEmpty ? 'download' : 'conflict'
  if (record.local === local) return record.remote === remote ? 'equal' : 'download'
  return record.remote === remote ? 'upload' : 'conflict'
}

export const chooseCurrentRows = (
  rows: WebDAVConflictRow[],
  group: string,
  choices: Readonly<Record<string, WebDAVChoice>>,
  record: SharedRecord,
  fence: string,
  partial = false,
) => {
  if (record.fence !== fence) return undefined
  const current = rows.filter(row => (row.group ?? row.id) === group &&
    (!partial || Object.prototype.hasOwnProperty.call(choices, row.id)))
  if (!current.length || current.some(row => !((choices[row.id] === 'local' && !row.localMissing) || (choices[row.id] === 'remote' && !row.remoteMissing)))) {
    return undefined
  }
  return new Map(current.map(row => [row.id, choices[row.id]]))
}

export const safeWebDAVFailure = (error: unknown) => {
  if (error instanceof WebDAVSyncFailure) return error.message
  const status = objectRecord(error) && typeof error.status === 'number' ? error.status : 0
  return status ? `请求失败（HTTP ${status}）` : '读取、验证或保存失败'
}
export class WebDAVSyncFailure extends Error {}
export const sharedRecordComplete = <T>(local: string, remote: string | undefined, mapping?: T): SharedRecord<T> =>
  ({ local, remote, mapping })
