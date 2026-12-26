import { webDAVSyncLog } from '@/core/webdavMusic/logger'
import { updateSetting } from '@/core/common'
import { preserveIgnoredProfileFields } from '@/core/playDetailProfile'
import settingActions from '@/store/setting/action'
import {
  applyWebDAVResourceData, getAllDataForSync, getWebDAVThemeSettings, projectWebDAVOrdinaryData, refreshWebDAVTheme, webdavSettingDomain,
  getWebDAVSettingScope, hasWebDAVSettingUnits, isIgnoredWebDAVUnit, sameWebDAVSettingRevision, webdavThemeSettingKeys as themeKeys, webdavThemeDarkKeys as darkKeys,
  type WebDAVOrdinaryDomain, type WebDAVSettingScope,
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
const emptyScope: WebDAVSettingScope = { ignored: [], revisions: {} }
const hasScope = (scope: WebDAVSettingScope) => !!(scope.ignored.length || Object.keys(scope.revisions).length)
const profilesKey = 'playDetail.profiles'
const scoped = (fields: Settings, scope: WebDAVSettingScope): Settings => {
  if (!scope.ignored.length) return fields
  const selected = Object.fromEntries(Object.entries(fields).filter(([key]) => !isIgnoredWebDAVUnit(key, scope)))
  if (Object.prototype.hasOwnProperty.call(selected, profilesKey)) {
    selected[profilesKey] = preserveIgnoredProfileFields(selected[profilesKey], undefined, scope.ignored)
  }
  return selected
}
const mergeSettingValue = (key: string, value: unknown, previous: unknown, scope: WebDAVSettingScope) =>
  key === profilesKey ? preserveIgnoredProfileFields(value, previous, scope.ignored) : value
const makeFence = (target: SharedTarget, L: Record<string, string>, R: Record<string, string>, base: SettingBase, scope: WebDAVSettingScope) =>
  digest([target.key, L, R, base, ...(hasScope(scope) ? [scope] : [])])
const baseline = (base: SettingBase, previous: WebDAVSettingScope, scope: WebDAVSettingScope): SettingBase =>
  !hasScope(previous) && !hasScope(scope) ? base : Object.fromEntries(Object.entries(base).filter(([key]) => !isIgnoredWebDAVUnit(key, scope) &&
    sameWebDAVSettingRevision(key, previous, scope)))
// A new local ignore may shrink an open conflict. Recheck the original raw data
// using its old scope; an unignore or actual data change requires a fresh preview.
const isReducedScope = (previous: WebDAVSettingScope, scope: WebDAVSettingScope) =>
  previous.ignored.every(key => scope.ignored.includes(key)) &&
  scope.ignored.some(key => !previous.ignored.includes(key)) &&
  [...new Set([...Object.keys(previous.revisions), ...Object.keys(scope.revisions)])]
    .every(key => (previous.revisions[key] ?? 0) === (scope.revisions[key] ?? 0) || scope.ignored.includes(key))

const describe = (value: unknown) => value === undefined ? '未设置' : typeof value === 'string' ? value : JSON.stringify(value)
const settingDirection = (pair: HashPair | undefined, local: string | null, remote: string | null) => {
  if (local === remote || (pair && pair.local === local && pair.remote === remote)) return 'equal'
  if (remote === null) return 'upload' // Missing keys have no deletion meaning.
  if (local === null) return 'download'
  if (!pair) return 'conflict'
  if (pair.local === local) return 'download'
  return pair.remote === remote ? 'upload' : 'conflict'
}

const compareFields = (
  { target, mode, choices, domain }: Options, record: SharedRecord<SettingBase>,
  L: Settings, R: Settings, scope: WebDAVSettingScope,
  summary: (key: string, local: unknown, remote: unknown) => Pick<WebDAVConflictRow, 'local' | 'remote'>,
  getBase?: (lHash: Record<string, string>, rHash: Record<string, string>) => SettingBase,
) => {
  const previous = record.settingScope ?? emptyScope
  const left = scoped(L, scope), right = scoped(R, scope)
  const lHash = hashFields(left)
  const rHash = hashFields(right)
  const originalBase = getBase?.(lHash, rHash) ?? { ...record.mapping }
  const base = baseline(originalBase, previous, scope)
  const fence = makeFence(target, lHash, rHash, base, scope)
  const rows: WebDAVConflictRow[] = []
  const upload: string[] = []
  const download: string[] = []
  const equal: string[] = []
  for (const key of new Set([...Object.keys(lHash), ...Object.keys(rHash)])) {
    const lh = lHash[key] ?? null
    const rh = rHash[key] ?? null
    const direction = mode === 'upload' ? (lh === rh ? 'equal' : 'upload')
      : mode === 'download' ? (rh === null || lh === rh ? 'equal' : 'download')
        : settingDirection(base[key], lh, rh)
    if (direction === 'conflict') rows.push({
      id: domain + ':' + key, group: domain, title: (domain === 'themes' ? '主题' : '系统设置') + ' · ' + key,
      ...summary(key, left[key], right[key]),
    })
    else if (direction === 'upload') upload.push(key)
    else if (direction === 'download') download.push(key)
    else equal.push(key)
  }
  let valid = mode !== 'resolve' || !!chooseCurrentRows(rows, domain, choices, record, fence)
  if (!valid && isReducedScope(previous, scope)) {
    const oldFence = makeFence(target, hashFields(scoped(L, previous)), hashFields(scoped(R, previous)), originalBase, previous)
    valid = !!chooseCurrentRows(rows, domain, choices, record, oldFence)
  }
  if (mode === 'resolve' && valid) {
    for (const row of rows.splice(0)) {
      const key = row.id.slice(domain.length + 1)
      ;(choices[row.id] === 'local' ? upload : download).push(key)
    }
  }
  return { lHash, rHash, base, scope, fence, rows, upload, download, equal, valid }
}

const finishFields = async (
  { target, isCurrent }: Options, record: SharedRecord<SettingBase>, plan: ReturnType<typeof compareFields>,
  nextRemote: Record<string, string>, remotePresent: boolean, stillCurrent: () => boolean,
  apply: () => Promise<Record<string, string>>,
) => {
  if (!isCurrent()) throw changed()
  const { lHash, base, scope, equal, upload, download, rows } = plan
  const nextLocal = { ...lHash }
  const mark = (keys: string[]) => {
    for (const key of keys) base[key] = { local: nextLocal[key] ?? null, remote: nextRemote[key] ?? null }
  }
  mark([...equal, ...upload])
  const finish = (): SharedRecord<SettingBase> => ({
    local: digest(nextLocal),
    ...(remotePresent ? { remote: digest(nextRemote) } : {}),
    mapping: { ...base },
    ...(hasScope(scope) ? { settingScope: scope } : {}),
    ...(rows.length ? { conflicts: rows, fence: makeFence(target, nextLocal, nextRemote, base, scope) } : {}),
  })
  let persisted = record
  if (download.length) {
    // The cloud PUT is complete; don't lose its successful comparisons if local apply fails.
    const partial = finish()
    await saveChanged(target, persisted, partial)
    persisted = partial
    if (!stillCurrent()) throw changed()
    const actual = await apply()
    if (!stillCurrent()) throw changed()
    Object.assign(nextLocal, actual)
    mark([...equal, ...upload, ...download])
  } else if (!stillCurrent()) {
    await saveChanged(target, persisted, finish())
    throw changed()
  }
  await saveChanged(target, persisted, finish())
  return rows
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
  const { target, mode, isCurrent, getRevision } = options
  const scope = getWebDAVSettingScope('settings')
  if (scope.ignored.length && !hasWebDAVSettingUnits('settings', scope)) return []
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
  const plan = compareFields(options, record, L, R, scope,
    (_key, local, remote) => ({ local: describe(local), remote: describe(remote) }))
  const { upload, download, rows, fence, valid, rHash } = plan
  if (mode === 'inspect' || !valid) {
    await saveChanged(target, record, { ...record, mapping: plan.base, settingScope: hasScope(scope) ? scope : undefined, conflicts: rows, fence })
    if (mode === 'resolve') throw changed()
    return rows
  }

  // Keep non-selected fields and the old wrapped envelope intact. Old whole backups
  // are migration input only: they are never overwritten by the selected settings.
  let remoteFields: Settings = { ...(parsed?.settingFields ?? R) }
  for (const key of upload) remoteFields[key] = mergeSettingValue(key, L[key], remoteFields[key], scope)
  const hasFields = Object.keys(plan.lHash).length > 0 || Object.keys(plan.rHash).length > 0
  const shouldWrite = mode !== 'download' && hasFields && (current.kind === 'missing' || upload.length > 0)
  webDAVSyncLog.info(`event=sync_plan status=planned domain=${options.domain} mode=${mode} upload=${shouldWrite} upload_fields=${upload.length} download_fields=${download.length} conflicts=${rows.length}`)
  if (shouldWrite) {
    const envelope = parsed?.envelope ?? { version: '2', data: {} }
    const data = parsed?.wrapped ? { ...(envelope.data as Settings), settings: remoteFields } : remoteFields
    await write(options, JSON.stringify({ ...envelope, lastModified: Date.now(), data }), current, stillCurrent)
  }
  const nextRemote = shouldWrite ? hashFields(scoped(asSettings(projectWebDAVOrdinaryData('settings', {
    settings: remoteFields as Partial<LX.AppSetting>,
  })), scope)) : rHash
  return finishFields(options, record, plan, nextRemote, current.kind === 'present' || shouldWrite, stillCurrent, async () => {
    const patch = Object.fromEntries(download.map(key => [key, mergeSettingValue(key, R[key], L[key], scope)])) as Partial<LX.AppSetting>
    await applySettings(patch)
    if (!stillCurrent()) throw changed()
    return hashFields(scoped(asSettings(await localData('settings')), scope))
  })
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

const syncImages = async (options: Options & { domain: 'images' }): Promise<WebDAVConflictRow[]> => {
  const { domain, target, mode, choices, isCurrent, getRevision } = options
  const record = await getRecord(target)
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  if (current.kind === 'missing' && record.remote !== undefined && mode !== 'upload') {
    if (isCurrent() && record.conflicts?.length)
      await saveChanged(target, record, { ...record, conflicts: [], fence: undefined })
    throw missing()
  }
  const parsed = current.kind === 'present' ? parseWebDAVZipFile('images.zip', current.body) : undefined
  const prior = parsed && projectWebDAVOrdinaryData(domain, parsed.data)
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
    id: domain, title: '导入的图片',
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
      key => webdavSettingDomain(key) === domain, parsed),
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

type ThemeMode = 'system' | 'dark' | 'light'
const themeScalars = (settings: Settings): Settings => {
  const fields = Object.fromEntries(Object.entries(settings).filter(([key]) => themeKeys.has(key)))
  const [auto, dark] = darkKeys.map(key => settings[key])
  // A partial legacy pair may be ambiguous; never infer an absent flag to be false.
  if (auto === true) fields.darkMode = 'system'
  else if (auto === false && typeof dark === 'boolean') fields.darkMode = dark ? 'dark' : 'light'
  return fields
}

const themeFields = (data: BackupData): Settings => {
  const settings = asSettings(data)
  const fields = themeScalars(settings)
  const packSettings = Object.fromEntries(Object.entries(settings).filter(([key]) =>
    !themeKeys.has(key) && !darkKeys.some(item => item === key))) as Partial<LX.AppSetting>
  if (Object.keys(packSettings).length || data.themesData !== undefined || data.privateFiles?.length) fields.pack = {
    settings: packSettings,
    ...(data.themesData !== undefined ? { themesData: data.themesData } : {}),
    privateFiles: data.privateFiles ?? [],
  } satisfies BackupData
  return fields
}

const themePatch = (fields: Settings, keys: string[]) => {
  const patch: Settings = {}
  for (const key of keys) {
    if (key === 'pack' || fields[key] === undefined) continue
    if (key === 'darkMode') {
      const mode = fields[key] as ThemeMode
      patch[darkKeys[0]] = mode === 'system'
      patch[darkKeys[1]] = mode === 'dark'
    } else patch[key] = fields[key]
  }
  return patch as Partial<LX.AppSetting>
}

const migrateThemeBase = (
  record: SharedRecord<SettingBase>, local: BackupData, remote: BackupData | undefined,
  lHash: Record<string, string>, rHash: Record<string, string>,
): SettingBase => {
  if (record.mapping) return { ...record.mapping }
  if (!remote || record.local === undefined || record.remote === undefined) return {}
  // Old versions only recorded the whole pack. Infer unit history from the proven unchanged side.
  const direction = decideSharedDirection(record, true, digest(local), digest(remote), resourceEmpty(local))
  if (direction === 'conflict') return {}
  return Object.fromEntries(Object.entries(lHash).filter(([key]) => rHash[key] !== undefined).map(([key, lh]) =>
    [key, { local: direction === 'upload' ? null : lh, remote: direction === 'download' ? null : rHash[key] }]))
}

const retainSelectedTheme = (local: BackupData, incoming: BackupData): BackupData => {
  if (incoming.themesData === undefined || incoming.settings?.['theme.id'] !== undefined) return incoming
  const selected = local.themesData?.find(theme => theme.id === local.settings?.['theme.id'])
  if (!selected || incoming.themesData.some(theme => theme.id === selected.id)) return incoming
  // An old backup without a selected ID must not remove the custom theme still selected locally.
  const fonts = new Set([selected.config, selected.darkConfig].flatMap(config => {
    const name = (config?.extInfo as Record<string, unknown> | undefined)?.['font-family']
    return typeof name === 'string' && name ? ['fonts/' + name] : []
  }))
  return {
    ...incoming, themesData: [...incoming.themesData, selected],
    privateFiles: incoming.privateFiles?.filter(file => !fonts.has(file.path) ||
      !local.privateFiles?.some(existing => existing.path === file.path)),
  }
}

const syncThemes = async (options: Options): Promise<WebDAVConflictRow[]> => {
  const { target, mode, isCurrent, getRevision } = options
  const scope = getWebDAVSettingScope('themes')
  if (scope.ignored.length && !hasWebDAVSettingUnits('themes', scope)) return []
  const record = await getRecord<SettingBase>(target)
  const current = await readTarget(target, mode === 'resolve' || mode === 'inspect')
  if (current.kind === 'missing' && record.remote !== undefined && mode !== 'upload') {
    if (isCurrent() && record.conflicts?.length)
      await saveChanged(target, record, { ...record, conflicts: [], fence: undefined })
    throw missing()
  }
  const parsed = current.kind === 'present' ? parseWebDAVZipFile('themes.zip', current.body) : undefined
  const remote = parsed ? projectWebDAVOrdinaryData('themes', parsed.data)
    : mode !== 'upload' && record.local === undefined && record.remote === undefined
      ? selectLegacy('themes', await options.readLegacyBackup?.()) : undefined
  if (!remote && mode === 'download') throw missing()
  await settingActions.flushSetting(true)
  const start = getRevision()
  const stillCurrent = () => isCurrent() && getRevision() === start
  const oldScope = record.settingScope ?? emptyScope
  const needPack = !scope.ignored.includes('pack') ||
    (!record.mapping && record.local !== undefined && record.remote !== undefined) ||
    (mode === 'resolve' && !oldScope.ignored.includes('pack') && isReducedScope(oldScope, scope))
  const local = needPack ? await localData('themes') : { settings: getWebDAVThemeSettings() }
  if (!stillCurrent()) throw changed()

  const L = themeFields(local)
  const R = themeFields(remote ?? {})
  const plan = compareFields(options, record, L, R, scope, (key, local, remote) => key === 'pack'
    ? { local: resourceSummary(local as BackupData, remote as BackupData), remote: resourceSummary(remote as BackupData, local as BackupData) }
    : { local: describe(local), remote: describe(remote) }, (lHash, rHash) => migrateThemeBase(record, local, remote, lHash, rHash))
  const { rows, fence, valid, upload, download, lHash, rHash } = plan
  if (mode === 'inspect' || !valid) {
    await saveChanged(target, record, { ...record, mapping: plan.base, settingScope: hasScope(scope) ? scope : undefined, conflicts: rows, fence })
    if (mode === 'resolve') throw changed()
    return rows
  }

  const pack = upload.includes('pack') ? L.pack as BackupData | undefined : undefined
  const patch = themePatch(L, upload)
  const nextRemote = { ...rHash }
  const hasFields = Object.keys(lHash).length > 0 || Object.keys(rHash).length > 0
  const shouldWrite = mode !== 'download' && hasFields && (current.kind === 'missing' || upload.length > 0)
  webDAVSyncLog.info(`event=sync_plan status=planned domain=${options.domain} mode=${mode} upload=${shouldWrite} upload_fields=${upload.length} download_fields=${download.length} conflicts=${rows.length}`)
  if (shouldWrite) {
    // Start from the cloud copy; unresolved fields and legacy metadata stay there.
    const merged: BackupData = {
      ...remote, ...pack,
      settings: { ...remote?.settings, ...pack?.settings, ...patch },
    }
    await write(options, createWebDAVResourceZip('themes', merged, Date.now(),
      key => webdavSettingDomain(key) === 'themes', parsed, !!parsed && !pack), current, stillCurrent)
    for (const key of upload) if (lHash[key] !== undefined) nextRemote[key] = lHash[key]
    if (pack) {
      const actual = themeFields(merged).pack as BackupData
      // The normal full local pack supplies the same resources and keys. Only a retained
      // legacy field/definition changes that unit's remote hash.
      if (actual.themesData !== pack.themesData ||
          Object.keys(asSettings(actual)).length !== Object.keys(asSettings(pack)).length)
        nextRemote.pack = digest(actual)
    }
  }

  return finishFields(options, record, plan, nextRemote, current.kind === 'present' || shouldWrite, stillCurrent, async () => {
    const patch = themePatch(R, download)
    if (download.includes('pack')) {
      const selected = retainSelectedTheme(local, R.pack as BackupData)
      await applyWebDAVResourceData('themes', { ...selected, settings: { ...selected.settings, ...patch } }, stillCurrent, applySettings)
      if (!stillCurrent()) throw changed()
      // Retained font files and legacy fields can make the actual restored pack different.
      return hashFields(scoped(themeFields(await localData('themes')), scope))
    }
    await applySettings(patch)
    if (download.includes('darkMode')) await refreshWebDAVTheme(stillCurrent)
    return { ...lHash, ...hashFields(scoped(themeScalars(getWebDAVThemeSettings()), scope)) }
  })
}

export const syncOrdinary = (options: Options) =>
  options.domain === 'settings' ? syncSettings(options)
    : options.domain === 'themes' ? syncThemes(options) : syncImages({ ...options, domain: options.domain })
