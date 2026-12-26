import { webDAVSyncLog } from '@/core/webdavMusic/logger'
import { updateSetting } from '@/core/common'
import settingActions from '@/store/setting/action'
import {
  applyWebDAVResourceData, getAllDataForSync, projectWebDAVOrdinaryData, webdavSettingDomain,
  type WebDAVOrdinaryDomain,
} from './syncHelpers'
import { createWebDAVResourceZip, parseWebDAVZipFile } from './webdavBackupFormat'
import {
  chooseCurrentRows, decideSharedDirection, digest, getRecord, objectRecord, readTarget, saveRecord,
  WebDAVSyncFailure, writeTarget, type SharedRecord, type SharedTarget,
  type WebDAVChoice, type WebDAVConflictRow, type WebDAVMode, type WebDAVResourceSummary,
} from './webdavSharedState'

type BackupData = LX.ConfigFile.AllDataV3['data']
type Settings = Record<string, unknown>
type HashPair = { local: string | null; remote: string | null }
type SettingBase = Record<string, HashPair>
type Options = {
  domain: WebDAVOrdinaryDomain
  target: SharedTarget
  mode: WebDAVMode
  choices: Readonly<Record<string, WebDAVChoice>>
  isCurrent: () => boolean
  getRevision: () => number
  readLegacyBackup?: () => Promise<BackupData | undefined>
}

const selectOne = (domain: WebDAVOrdinaryDomain): LX.ConfigFile.BackupSelection => ({
  lists: false, cookies: false, webAccounts: false, playStats: false, downloadTasks: false,
  settings: false, themes: false, images: false, [domain]: true,
})
const changed = () => new WebDAVSyncFailure('同步内容已变化，请重新查看')
const missing = () => new WebDAVSyncFailure('未找到对应备份')
const invalid = () => new WebDAVSyncFailure('备份格式无效，已保留原数据')
const asSettings = (data: BackupData): Settings => data.settings ?? {}
const localData = async (domain: WebDAVOrdinaryDomain) => {
  const data = projectWebDAVOrdinaryData(domain, await getAllDataForSync(selectOne(domain), true))
  const background = data.settings?.['theme.customBgPicPath']
  if (domain === 'images' && background && !data.privateFiles?.some(file => file.path === background))
    delete data.settings!['theme.customBgPicPath']
  return data
}
const parseSettings = (body: string) => {
  const envelope: unknown = JSON.parse(body)
  if (!objectRecord(envelope) || !objectRecord(envelope.data)) throw invalid()
  const wrapped = Object.prototype.hasOwnProperty.call(envelope.data, 'settings')
  const settingFields = wrapped ? envelope.data.settings : envelope.data
  if (!objectRecord(settingFields)) throw invalid()
  const remote = projectWebDAVOrdinaryData('settings', { settings: settingFields as Partial<LX.AppSetting> })
  return { envelope, data: remote, wrapped, settingFields }
}

const parseResource = (domain: 'themes' | 'images', body: string) =>
  projectWebDAVOrdinaryData(domain, parseWebDAVZipFile(domain + '.zip', body).data)

const selectLegacy = (domain: WebDAVOrdinaryDomain, data?: BackupData): BackupData | undefined => {
  if (!data || data.selection?.[domain] === false) return
  if (domain === 'settings' && data.settings === undefined) return
  if (domain !== 'settings') {
    if (data.privateFiles !== undefined && !Array.isArray(data.privateFiles)) throw invalid()
    const selectedFiles = data.privateFiles && (!data.privateFiles.length ||
      data.privateFiles.some(file => typeof file?.path === 'string' && (domain === 'themes'
        ? file.path.startsWith('fonts/')
        : file.path.startsWith('theme_images/') || file.path.startsWith('backgrounds/'))))
    if (!selectedFiles && !(domain === 'themes' && data.themesData !== undefined) &&
        !Object.keys(data.settings ?? {}).some(key => webdavSettingDomain(key) === domain)) return
  }
  return projectWebDAVOrdinaryData(domain, data)
}

const saveChanged = <T>(target: SharedTarget, old: SharedRecord<T>, next: SharedRecord<T>) =>
  digest(old) === digest(next) ? Promise.resolve() : saveRecord(target, next)
const hashFields = (settings: Settings) =>
  Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, digest(value)])) as Record<string, string>
const makeFence = (target: SharedTarget, L: Record<string, string>, R: Record<string, string>, base: SettingBase) =>
  digest([target.key, L, R, base])
const describe = (value: unknown) => value === undefined ? '未设置' : typeof value === 'string' ? value : JSON.stringify(value)
const settingDirection = (pair: HashPair | undefined, local: string | null, remote: string | null) => {
  if (local === remote || (pair && pair.local === local && pair.remote === remote)) return 'equal'
  if (remote === null) return 'upload' // Missing keys have no deletion meaning.
  if (local === null) return 'download'
  if (!pair) return 'conflict'
  if (pair.local === local) return 'download'
  return pair.remote === remote ? 'upload' : 'conflict'
}

const write = async (
  options: Options, body: string, current: Awaited<ReturnType<typeof readTarget>>,
  stillCurrent: () => boolean,
) => {
  const result = await writeTarget(options.target, body, current, stillCurrent, options.mode === 'upload')
  if (result === 'written') return
  if (result === 'precondition_failed' && options.isCurrent()) {
    // Recalculate conflicts against the new version, not the failed PUT body.
    await syncOrdinary({ ...options, mode: 'inspect' })
  }
  throw new WebDAVSyncFailure(result === 'missing_validator'
    ? '云端没有可用的写入版本，未覆盖' : '云端已变化，请重新同步')
}

const applySettings = async (patch: Partial<LX.AppSetting>) => {
  if (!Object.keys(patch).length) return
  updateSetting(patch, 'webdav')
  await settingActions.flushSetting(true)
}

const syncSettings = async (options: Options): Promise<WebDAVConflictRow[]> => {
  const { target, mode, choices, isCurrent, getRevision } = options
  const record = await getRecord<SettingBase>(target)
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  if (current.kind === 'missing' && record.remote !== undefined && mode !== 'upload') {
    if (isCurrent() && record.conflicts?.length)
      await saveChanged(target, record, { ...record, conflicts: [], fence: undefined })
    throw missing()
  }
  const parsed = current.kind === 'present' ? parseSettings(current.body) : undefined
  const legacy = !parsed && mode !== 'upload' && record.local === undefined && record.remote === undefined
    ? selectLegacy('settings', await options.readLegacyBackup?.()) : undefined
  const incoming = parsed?.data ?? legacy
  const selectedFieldsMissing = parsed && Object.keys(parsed.settingFields).length > 0 &&
    !Object.keys(asSettings(parsed.data)).length
  if ((!incoming && mode === 'download') || (selectedFieldsMissing && mode !== 'upload' &&
      (mode === 'download' || record.remote !== undefined))) throw missing()
  await settingActions.flushSetting(true)
  const start = getRevision()
  const stillCurrent = () => isCurrent() && getRevision() === start
  const L = asSettings(await localData('settings'))
  const R = asSettings(incoming ?? {})
  if (!stillCurrent()) throw changed()
  const lHash = hashFields(L)
  const rHash = hashFields(R)
  const base: SettingBase = { ...record.mapping }
  const fence = makeFence(target, lHash, rHash, base)
  const keys = [...new Set([...Object.keys(L), ...Object.keys(R)])]
  const rows: WebDAVConflictRow[] = []
  const upload: string[] = []
  const download: string[] = []
  const equal: string[] = []
  for (const key of keys) {
    const lh = lHash[key] ?? null
    const rh = rHash[key] ?? null
    const direction = mode === 'upload' ? (lh === rh ? 'equal' : 'upload')
      : mode === 'download' ? (rh === null || lh === rh ? 'equal' : 'download')
        : settingDirection(base[key], lh, rh)
    if (direction === 'conflict') rows.push({
      id: 'settings:' + key, group: 'settings', title: '系统设置 · ' + key,
      local: describe(L[key]), remote: describe(R[key]),
    })
    else if (direction === 'upload') upload.push(key)
    else if (direction === 'download') download.push(key)
    else equal.push(key)
  }
  if (mode === 'inspect' || (mode === 'resolve' && !chooseCurrentRows(rows, 'settings', choices, record, fence))) {
    await saveChanged(target, record, { ...record, conflicts: rows, fence })
    if (mode === 'resolve') throw changed()
    return rows
  }
  if (mode === 'resolve') {
    for (const row of rows.splice(0)) {
      const key = row.id.slice('settings:'.length)
      ;(choices[row.id] === 'local' ? upload : download).push(key)
    }
  }

  // Keep non-selected fields and the old wrapped envelope intact. Old whole backups
  // are migration input only: they are never overwritten by the selected settings.
  let remoteFields: Settings = { ...(parsed?.settingFields ?? R) }
  for (const key of upload) remoteFields[key] = L[key]
  const shouldWrite = mode !== 'download' && (current.kind === 'missing' || upload.length > 0)
  webDAVSyncLog.info(`event=sync_plan status=planned domain=${options.domain} mode=${mode} upload=${shouldWrite} upload_fields=${upload.length} download_fields=${download.length} conflicts=${rows.length}`)
  if (shouldWrite) {
    const envelope = parsed?.envelope ?? { version: '2', data: {} }
    const data = parsed?.wrapped ? { ...(envelope.data as Settings), settings: remoteFields } : remoteFields
    await write(options, JSON.stringify({ ...envelope, lastModified: Date.now(), data }), current, stillCurrent)
  }
  if (!isCurrent()) throw changed()

  const nextRemote = shouldWrite ? hashFields(asSettings(projectWebDAVOrdinaryData('settings', {
    settings: remoteFields as Partial<LX.AppSetting>,
  }))) : rHash
  const nextLocal = { ...lHash }
  for (const key of [...equal, ...upload]) base[key] = {
    local: nextLocal[key] ?? null, remote: nextRemote[key] ?? null,
  }
  const finish = (pending: WebDAVConflictRow[]) => {
    const completed: SharedRecord<SettingBase> = {
      local: digest(nextLocal),
      ...(current.kind === 'present' || shouldWrite ? { remote: digest(nextRemote) } : {}),
      mapping: { ...base },
      ...(pending.length ? { conflicts: pending, fence: makeFence(target, nextLocal, nextRemote, base) } : {}),
    }
    return completed
  }
  // The cloud PUT is already complete. Keep its successful keys if applying another
  // key fails or the user edits local settings during the wait.
  let persisted = record
  if (download.length) {
    const partial = finish(rows)
    await saveChanged(target, persisted, partial)
    persisted = partial
    if (!stillCurrent()) throw changed()
    const patch = Object.fromEntries(download.map(key => [key, R[key]])) as Partial<LX.AppSetting>
    await applySettings(patch)
    if (!stillCurrent()) throw changed()
    const actual = hashFields(asSettings(await localData('settings')))
    if (!stillCurrent()) throw changed()
    Object.assign(nextLocal, actual)
    for (const key of [...equal, ...upload, ...download]) {
      base[key] = { local: actual[key] ?? null, remote: nextRemote[key] ?? null }
    }
  } else if (!stillCurrent()) {
    await saveChanged(target, persisted, finish(rows))
    throw changed()
  }
  await saveChanged(target, persisted, finish(rows))
  return rows
}

const resourceEmpty = (data: BackupData) => !data.privateFiles?.length && !data.themesData?.length &&
  !Object.values(data.settings ?? {}).some(value => value !== '' && value !== undefined)
const resourceSummary = (data: BackupData, other: BackupData): WebDAVResourceSummary => {
  const previous = new Map((other.privateFiles ?? []).map(file => [file.path, file.data]))
  const differences = (data.privateFiles ?? []).filter(file => previous.get(file.path) !== file.data)
  const S = asSettings(data)
  const O = asSettings(other)
  const settings = [...new Set([...Object.keys(S), ...Object.keys(O)])]
    .filter(key => digest(S[key]) !== digest(O[key]))
  const themes = data.themesData
  const themeExamples: string[] = []
  for (const [index, theme] of (themes ?? []).entries()) {
    const hash = digest(theme)
    if (hash === digest(other.themesData?.[index])) continue
    themeExamples.push(theme.name + ' · ' + hash.slice(0, 8))
    if (themeExamples.length === 5) break
  }
  return {
    kind: 'resources',
    resourceCount: data.privateFiles?.length ?? 0,
    themeCount: themes?.length,
    fields: settings.map(key => {
      const value = S[key]
      const theme = typeof value === 'string' && ['theme.id', 'theme.lightId', 'theme.darkId'].includes(key)
        ? themes?.find(theme => value === theme.id || value === 'user_theme_' + theme.id)
        : undefined
      return { key, value: theme ? theme.name + ' (' + value + ')' : describe(value) }
    }),
    examples: [...differences.slice(0, 5).map(file => file.path + ' · ' + digest(file.data).slice(0, 8)), ...themeExamples],
  }
}

const syncResources = async (options: Options & { domain: 'themes' | 'images' }): Promise<WebDAVConflictRow[]> => {
  const { domain, target, mode, choices, isCurrent, getRevision } = options
  const record = await getRecord(target)
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  if (current.kind === 'missing' && record.remote !== undefined && mode !== 'upload') {
    if (isCurrent() && record.conflicts?.length)
      await saveChanged(target, record, { ...record, conflicts: [], fence: undefined })
    throw missing()
  }
  const prior = current.kind === 'present' ? parseResource(domain, current.body) : undefined
  const legacy = !prior && mode !== 'upload' && record.local === undefined && record.remote === undefined
    ? selectLegacy(domain, await options.readLegacyBackup?.()) : undefined
  const remote = prior ?? legacy
  if (!remote && mode === 'download') throw missing()
  await settingActions.flushSetting(true)
  const start = getRevision()
  const stillCurrent = () => isCurrent() && getRevision() === start
  const local = await localData(domain)
  if (!stillCurrent()) throw changed()
  const L = digest(local)
  const R = remote ? digest(remote) : ''
  const fence = digest([target.key, L, R, record.local, record.remote])
  let direction = decideSharedDirection(record, remote !== undefined, L, R, resourceEmpty(local))
  const rows: WebDAVConflictRow[] = direction === 'conflict' ? [{
    id: domain, title: domain === 'themes' ? '主题' : '导入的图片',
    local: resourceSummary(local, remote ?? {}),
    remote: remote ? resourceSummary(remote, local) : '未找到对应备份', remoteMissing: !remote,
  }] : []
  if (mode === 'upload') direction = 'upload'
  else if (mode === 'download') direction = 'download'
  else if (mode === 'resolve') {
    const choice = chooseCurrentRows(rows, domain, choices, record, fence)?.get(domain)
    if (!choice) {
      await saveChanged(target, record, { ...record, conflicts: rows, fence })
      throw changed()
    }
    direction = choice === 'local' ? 'upload' : 'download'
  }
  if (mode === 'inspect' || direction === 'conflict') {
    await saveChanged(target, record, { ...record, conflicts: rows, fence })
    return rows
  }
  if (!stillCurrent()) throw changed()
  // A legacy input is migrated to its own file on automatic sync; explicit download
  // never writes to the source device. Choosing cloud doesn't upload local extra files.
  const content = direction === 'upload' ? local : remote
  const shouldWrite = mode !== 'download' && (current.kind === 'missing' || (direction === 'upload' && L !== R))
  webDAVSyncLog.info(`event=sync_plan status=planned domain=${domain} mode=${mode} direction=${direction} upload=${shouldWrite} restore=${direction === 'download' && !!remote && L !== R}`)
  if (shouldWrite) {
    if (!content) throw missing()
    await write(options, createWebDAVResourceZip(domain, content, Date.now(),
      key => webdavSettingDomain(key) === domain, current.kind === 'present' ? current.body : undefined),
    current, stillCurrent)
  }
  if (!stillCurrent()) {
    // A confirmed upload remains a common snapshot even when the user changes
    // the local pack while the PUT is in flight. The new local edit is next-round work.
    if (isCurrent() && shouldWrite && direction !== 'download')
      await saveChanged(target, record, { local: L, remote: digest(content) })
    throw changed()
  }
  let actual = L
  if (direction === 'download' && remote && L !== R) {
    await applyWebDAVResourceData(domain, remote, stillCurrent, applySettings)
    if (!stillCurrent()) throw changed()
    // Excluded or locally retained files can make the sides legitimately different.
    // Record their actual hashes instead of falsely marking them equal.
    actual = digest(await localData(domain))
  }
  if (!stillCurrent()) throw changed()
  await saveChanged(target, record, {
    local: actual,
    ...(current.kind === 'present' || shouldWrite ? { remote: shouldWrite ? digest(content) : R } : {}),
  })
  return []
}

export const syncOrdinary = (options: Options) =>
  options.domain === 'settings' ? syncSettings(options) : syncResources({ ...options, domain: options.domain })
