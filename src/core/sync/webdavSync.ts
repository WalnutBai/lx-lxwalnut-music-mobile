import { AppState, type AppStateStatus } from 'react-native'
import * as webdav from '@/utils/webdav'
import { confirmDialog, toast } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import { debounce } from '@/utils/common'
import { getAllDataForSync, restoreBackupData, filterWebDAVSystemSettings } from './syncHelpers'
import {
  createWebDAVBackupFiles, getSelectedWebDAVBackupFileNames, parseWebDAVJsonFile, parseWebDAVZipFile,
} from './webdavBackupFormat'
import {
  clearSharedReads, contentTarget, digest, getRecord, objectRecord, readTarget, safeWebDAVFailure,
  saveRecord, sharedRecordComplete, WebDAVSyncFailure, writeTarget, type WebDAVChoice,
  type WebDAVConflictRow, type WebDAVMode,
} from './webdavSharedState'
import { syncSharedPlaylists } from './webdavPlaylistSync'
import { syncSharedCookies, syncSharedSources } from './webdavSharedItems'
import { WEBDAV_COOKIE_PLATFORMS } from './webdavCookies'
import { isWebDAVLocalDataReady } from './webdavReadiness'

type BackupData = LX.ConfigFile.AllDataV3['data']
type Domain = 'lists' | 'userApis' | 'cookies' | 'playStats' | 'settings' | 'themes' | 'images'
type OrdinaryDomain = Exclude<Domain, 'lists' | 'userApis' | 'cookies'>
const labels: Record<Domain, string> = {
  lists: '歌单', userApis: '自定义音源', cookies: 'Cookie', playStats: '听歌统计',
  settings: '系统设置', themes: '主题', images: '导入的图片',
}
type Busy = 'sync' | 'upload' | 'download'
interface Status {
  busy: Busy | null
  failures: string[]
  pending: WebDAVConflictRow[]
  pendingRevision: number
}
let status: Status = { busy: null, pending: [], failures: [], pendingRevision: 0 }
const listeners = new Set<() => void>()
export const getWebDAVSyncStatus = () => status
export const subscribeWebDAVSyncStatus = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const setStatus = (patch: Partial<Status>) => {
  status = { ...status, ...patch }
  for (const listener of listeners) listener()
}
const pendingDomains = new Set<Domain>()
const pendingFences = new Map<string, string | undefined>()
const revision = new Map<Domain, number>()
const enabled = (): Record<Domain, boolean> => {
  const settings = settingState.setting
  return {
    lists: settings['sync.webdav.syncLists'],
    userApis: settings['sync.webdav.syncUserApis'] ?? settings['sync.webdav.syncSettings'],
    cookies: settings['sync.webdav.syncCookies'],
    playStats: settings['sync.webdav.syncPlayStats'],
    settings: settings['sync.webdav.syncSettings'],
    themes: settings['sync.webdav.syncThemes'],
    images: settings['sync.webdav.syncImages'],
  }
}
const selectedDomains = () => Object.entries(enabled()).filter(([, yes]) => yes).map(([domain]) => domain as Domain)
const autoEnabled = () => isWebDAVLocalDataReady() && settingState.setting['sync.webdav.autoSync'] &&
  settingState.setting['sync.webdav.autoSyncFrequency'] !== 'off' &&
  !!settingState.setting['sync.webdav.url'] && selectedDomains().length > 0
const realtime = () => settingState.setting['sync.webdav.autoSyncFrequency'] === 'realtime'
const connectionFence = () => {
  const s = settingState.setting
  return JSON.stringify([s['sync.webdav.url'], s['sync.webdav.username'], s['sync.webdav.password'], s['sync.webdav.path']])
}
const cookieSettingKeys = new Set([
  'common.wy_cookie', 'common.wy_serpapi_key', 'common.tx_cookie', 'common.tx_cookie_source',
  'common.kg_cookie', 'common.xiaomi_cookie', 'common.xiaomi_service_token', 'sync.webdav.cookieIntents',
])
const sharedGroup = (row: WebDAVConflictRow) => row.group ?? row.id
const domainForRow = (row: WebDAVConflictRow): Domain | undefined => {
  const key = sharedGroup(row)
  if (key.startsWith('cookies:')) return 'cookies'
  return key === 'lists' || key === 'userApis' ? key : undefined
}
const mark = (domain: Domain) => {
  revision.set(domain, (revision.get(domain) ?? 0) + 1)
  if (status.pending.some(row => domainForRow(row) === domain)) {
    setStatus({ pendingRevision: status.pendingRevision + 1 })
  }
  if (!autoEnabled() || !realtime() || !enabled()[domain]) return
  pendingDomains.add(domain)
  if (!status.busy) debouncedSync()
}
export const markListsChanged = () => mark('lists')
global.app_event.on('webdavSyncChanged', mark)
global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>, values: Partial<LX.AppSetting>, origin?: 'webdav') => {
  const modified = keys.map(String)
  if (modified.some(key => ['sync.webdav.url', 'sync.webdav.username', 'sync.webdav.password', 'sync.webdav.path'].includes(key))) {
    clearSharedReads()
    pendingDomains.clear()
    pendingFences.clear()
    setStatus({ pending: [], failures: [], pendingRevision: status.pendingRevision + 1 })
    void loadWebDAVSyncStatus()
  } else if (modified.some(key => key.startsWith('sync.webdav.sync'))) {
    const pending = status.pending.filter(row => {
      const domain = domainForRow(row)
      return domain && enabled()[domain]
    })
    if (pending.length !== status.pending.length) setStatus({ pending, pendingRevision: status.pendingRevision + 1 })
    void loadWebDAVSyncStatus()
  }
  if (origin === 'webdav') return
  if (modified.some(key => cookieSettingKeys.has(key))) mark('cookies')
  if (modified.some(key => key.startsWith('theme.'))) mark('themes')
  const settingsChanges = Object.fromEntries(Object.entries(values ?? {}).filter(([key]) => !key.startsWith('theme.')))
  if (Object.keys(filterWebDAVSystemSettings(settingsChanges)).length) mark('settings')
})

const filesFor = {
  lists: 'playlists.json', userApis: 'user_apis.json', cookies: 'cookies.json',
  settings: 'settings.json', playStats: 'play-stats.json',
  themes: 'themes.zip', images: 'images.zip',
} satisfies Record<Domain, string>
const selectOne = (domain: OrdinaryDomain): LX.ConfigFile.BackupSelection => ({
  lists: false, cookies: false, webAccounts: false, playStats: false, downloadTasks: false,
  settings: false, themes: false, images: false, [domain]: true,
})

export const loadWebDAVSyncStatus = async (domains: ReadonlySet<Domain> = new Set(['lists', 'userApis', 'cookies'])) => {
  if (!settingState.setting['sync.webdav.url']) return
  const fence = connectionFence()
  const s = settingState.setting
  const select = enabled()
  const refreshed: Domain[] = [...domains].filter(domain => domain === 'lists' || domain === 'userApis' || domain === 'cookies')
  if (!refreshed.length) return
  const entries = refreshed.flatMap<{ group: string; target: ReturnType<typeof contentTarget>; unit?: string }>(domain => !select[domain] ? [] :
    domain === 'cookies' ? WEBDAV_COOKIE_PLATFORMS.map(p => ({ group: 'cookies:' + p, target: contentTarget(s, filesFor.cookies), unit: 'cookies:' + p })) :
      [{ group: domain, target: contentTarget(s, filesFor[domain]), unit: undefined }])
  const records = await Promise.all(entries.map(async ({ group, target, unit }) => ({ group, record: await getRecord(target, unit) }))).catch(() => null)
  if (!records || fence !== connectionFence()) return
  const retained = status.pending.filter(row => { const domain = domainForRow(row); return domain && enabled()[domain] && !refreshed.includes(domain) })
  const rows = [...retained, ...records.flatMap(({ record }) => record.conflicts ?? [])].filter(row => {
    const domain = domainForRow(row)
    return domain && enabled()[domain]
  })
  // Preserve stable row ordering so an unrelated successful item does not reset current selections.
  const order = new Map(status.pending.map((row, index) => [row.id, index]))
  rows.sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER))
  let changed = JSON.stringify(rows) !== JSON.stringify(status.pending)
  const active = new Set(rows.map(sharedGroup))
  for (const { group, record } of records) {
    if (active.has(group) && pendingFences.get(group) !== record.fence) changed = true
    if (active.has(group)) pendingFences.set(group, record.fence)
    else pendingFences.delete(group)
  }
  for (const group of pendingFences.keys()) if (!active.has(group)) pendingFences.delete(group)
  if (changed) setStatus({ pending: rows, pendingRevision: status.pendingRevision + 1 })
}

const runOrdinary = async (
  domain: OrdinaryDomain,
  mode: WebDAVMode,
  isCurrent: () => boolean,
  getRevision: () => number,
  readLegacyBackup: () => Promise<BackupData | undefined>,
) => {
  const selection = selectOne(domain)
  const target = contentTarget(settingState.setting, filesFor[domain])
  const timestamp = Date.now()
  const start = getRevision()
  const record = await getRecord(target)
  if (mode === 'download') {
    const [name] = getSelectedWebDAVBackupFileNames(selection)
    const binary = name.endsWith('.zip')
    const raw = binary ? await webdav.downloadBinaryFile(target.path) : await webdav.downloadFile(target.path)
    let incoming: BackupData | undefined
    if (raw) {
      incoming = (binary ? parseWebDAVZipFile(name, raw) : parseWebDAVJsonFile(name, raw)).data
    } else if (record.remote === undefined) {
      if (domain === 'playStats') {
        for (const alias of ['playlists.json', 'lists.json']) {
          const file = await readTarget(contentTarget(settingState.setting, alias))
          if (file.kind !== 'present') continue
          const candidate = parseWebDAVJsonFile(alias, file.body).data
          if (candidate.playStats || candidate.playHistory) {
            incoming = candidate
            break
          }
        }
      }
      if (!incoming && isCurrent()) incoming = await readLegacyBackup()
    }
    if (!incoming || !isCurrent() || start !== getRevision()) return
    const markAt = start
    await restoreBackupData(incoming, selection, next => {
      if (isCurrent() && markAt === getRevision()) updateSetting(next, 'webdav')
    })
    if (markAt === getRevision() && isCurrent()) {
      const { selection: _, ...data } = await getAllDataForSync(selection, true)
      if (markAt === getRevision() && isCurrent()) await saveRecord(target, sharedRecordComplete(digest(data), raw ? 'present' : undefined))
    }
    return
  }
  const { selection: _, ...data } = await getAllDataForSync(selection, true)
  const hash = digest(data)
  if (mode !== 'upload' && record.local === hash) return
  for await (const file of createWebDAVBackupFiles(data, selection, timestamp)) {
    if (start !== getRevision() || !isCurrent()) return
    if (domain === 'settings') {
      const current = await readTarget(target)
      if (start !== getRevision() || !isCurrent()) return
      if (current.kind === 'present') {
        const envelope: unknown = JSON.parse(current.body)
        if (!objectRecord(envelope) || !objectRecord(envelope.data)) {
          throw new WebDAVSyncFailure('设置备份格式无效，未覆盖')
        }
        const previous = envelope.data
        const mixed = 'settings' in previous ||
          Object.keys(previous).some(key => !Object.prototype.hasOwnProperty.call(data.settings ?? {}, key)) ||
          Object.keys(envelope).some(key => !['version', 'lastModified', 'data'].includes(key))
        if (mixed) {
          if ('settings' in previous && !objectRecord(previous.settings)) throw new WebDAVSyncFailure('设置备份格式无效，未覆盖')
          const nextData = objectRecord(previous.settings)
            ? { ...previous, settings: { ...previous.settings, ...data.settings } }
            : { ...previous, ...data.settings }
          const written = await writeTarget(target, JSON.stringify({ ...envelope, lastModified: timestamp, data: nextData }), current, () => isCurrent() && getRevision() === start)
          if (written !== 'written') {
            if (written === 'precondition_failed' && isCurrent()) await readTarget(target, true)
            throw new WebDAVSyncFailure(written === 'missing_validator'
              ? '旧混合备份缺少写入版本，已保留原文件'
              : '云端设置已变化，请重新同步')
          }
          continue
        }
      }
      await webdav.uploadFile(target.path, file.content as string, () => isCurrent() && start === getRevision())
    } else if (file.binary) await webdav.uploadBinaryFile(target.path, file.content as Uint8Array, () => isCurrent() && start === getRevision())
    else await webdav.uploadFile(target.path, file.content as string, () => isCurrent() && start === getRevision())
  }
  if (isCurrent() && start === getRevision()) await saveRecord(target, sharedRecordComplete(hash, 'present'))
}

const run = async (
  mode: WebDAVMode,
  domains: Domain[],
  automatic = false,
  choices: Readonly<Record<string, WebDAVChoice>> = {},
) => {
  if (status.busy || !settingState.setting['sync.webdav.url'] || !domains.length) return false
  const fence = connectionFence()
  const wanted = new Set(domains.filter(domain => enabled()[domain]))
  if (!wanted.size) return false
  const roundStarts = new Map([...wanted].map(domain => [domain, revision.get(domain) ?? 0]))
  for (const domain of wanted) pendingDomains.delete(domain)
  const failures: string[] = []
  const rows: WebDAVConflictRow[] = []
  const s = settingState.setting
  let legacyRead: Promise<BackupData | undefined> | undefined
  const readLegacyBackup = () => {
    if (fence !== connectionFence()) return Promise.resolve(undefined)
    return legacyRead ??= (async () => {
      const value = await readTarget(contentTarget(s, 'backup.json'))
      if (value.kind === 'missing') return
      const backup: unknown = JSON.parse(value.body)
      if (!objectRecord(backup) || backup.type !== 'allData_v3' || !objectRecord(backup.data)) {
        throw new WebDAVSyncFailure('旧版备份格式无效，已保留原数据')
      }
      return backup.data as BackupData
    })()
  }
  setStatus({ busy: mode === 'upload' || mode === 'download' ? mode : 'sync' })
  try {
    for (const domain of wanted) {
      const sameConnection = () => fence === connectionFence()
      const isCurrent = () => sameConnection() && enabled()[domain] && (!automatic || autoEnabled())
      const getRevision = () => revision.get(domain) ?? 0
      const target = contentTarget(s, filesFor[domain])
      if (!isCurrent()) continue
      try {
        if (domain === 'lists') rows.push(...await syncSharedPlaylists({
          target, legacy: contentTarget(s, 'lists.json'), mode, choices, isCurrent, getRevision, readLegacyBackup,
        }))
        else if (domain === 'userApis') rows.push(...await syncSharedSources({
          target, legacy: contentTarget(s, 'settings.json'), mode, choices, isCurrent, getRevision, readLegacyBackup,
        }))
        else if (domain === 'cookies') {
          const result = await syncSharedCookies({
            target, legacy: contentTarget(s, 'accounts.json'), mode, choices, isCurrent, getRevision, readLegacyBackup,
          })
          rows.push(...result.rows)
          failures.push(...result.failures)
          if (result.failures.length && realtime() && autoEnabled() && isCurrent()) pendingDomains.add(domain)
        } else if (mode !== 'resolve' && mode !== 'inspect') {
          await runOrdinary(domain, mode, isCurrent, getRevision, readLegacyBackup)
        }
      } catch (error) {
        failures.push(`${labels[domain]}：${safeWebDAVFailure(error)}`)
        if (realtime() && autoEnabled() && isCurrent()) pendingDomains.add(domain)
      }
    }
    if (fence !== connectionFence()) return false
    await loadWebDAVSyncStatus(wanted)
    if (fence !== connectionFence()) return false
    const nextPending = status.pending.filter(row => {
      const domain = domainForRow(row)
      return domain && enabled()[domain]
    })
    setStatus({
      pending: nextPending, failures,
    })
    if (!failures.length) updateSetting({ 'sync.webdav.lastSyncTimeLists': Date.now() })
    if (!automatic) {
      if (failures.length) toast(failures[0], 'long')
      else if (!nextPending.length && !rows.length) {
        toast(mode === 'upload' ? 'WebDAV 备份上传成功' : mode === 'download' ? 'WebDAV 备份下载成功' : 'WebDAV 同步完成')
      }
    }
    return !failures.length
  } finally {
    setStatus({ busy: null })
    // Retry only when there is genuinely new work, not as a tight loop on failures.
    if (autoEnabled() && realtime() && [...pendingDomains].some(domain =>
      !roundStarts.has(domain) || (revision.get(domain) ?? 0) !== roundStarts.get(domain),
    )) debouncedSync()
  }
}

const debouncedSync = debounce(() => {
  if (!autoEnabled() || !realtime() || status.busy || !pendingDomains.size) return
  void run('sync', [...pendingDomains], true)
}, 3000)

export const triggerScheduledWebDAVSync = async () => {
  if (!autoEnabled() || status.busy) return false
  const frequency = settingState.setting['sync.webdav.autoSyncFrequency']
  const now = new Date()
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const thursday = new Date(now)
  thursday.setDate(now.getDate() + (4 - (now.getDay() || 7)))
  const weekYear = thursday.getFullYear()
  const weekOne = new Date(weekYear, 0, 4)
  const weekOneMonday = weekOne.getDate() - (weekOne.getDay() || 7) + 1
  weekOne.setDate(weekOneMonday)
  const weekNumber = Math.floor((Date.UTC(weekYear, thursday.getMonth(), thursday.getDate()) -
    Date.UTC(weekYear, weekOne.getMonth(), weekOne.getDate())) / 604800000) + 1
  const week = `${weekYear}-W${String(weekNumber).padStart(2, '0')}`
  const shouldRun = frequency === 'startup' || frequency === 'realtime' ||
    (frequency === 'daily' && settingState.setting['sync.webdav.lastAutoSyncDay'] !== day) ||
    (frequency === 'weekly' && settingState.setting['sync.webdav.lastAutoSyncWeek'] !== week)
  if (!shouldRun) return false
  const success = await run('sync', selectedDomains(), true)
  if (success) updateSetting({
    ...(frequency === 'daily' ? { 'sync.webdav.lastAutoSyncDay': day } : {}),
    ...(frequency === 'weekly' ? { 'sync.webdav.lastAutoSyncWeek': week } : {}),
  })
  return success
}

let appState = AppState.currentState
AppState.addEventListener('change', (next: AppStateStatus) => {
  const was = appState
  appState = next
  if (next === 'active' && was !== 'active' && realtime() && autoEnabled()) {
    for (const domain of ['lists', 'userApis', 'cookies'] as const) if (enabled()[domain]) pendingDomains.add(domain)
    if (status.busy) {
      // A foreground read requested during a round must survive that round.
      for (const domain of pendingDomains) revision.set(domain, (revision.get(domain) ?? 0) + 1)
    } else debouncedSync()
  }
})

const checkManual = () => {
  if (status.busy) return false
  if (!isWebDAVLocalDataReady()) { toast('本地数据还在加载，请稍后'); return false }
  if (!settingState.setting['sync.webdav.url']) { toast('请先配置 WebDAV 同步'); return false }
  if (!selectedDomains().length) { toast('请至少选择一项同步内容'); return false }
  return true
}
export const manualSyncBackup = async () => {
  if (checkManual()) await run('sync', selectedDomains())
}
const manualDirection = async (mode: 'upload' | 'download') => {
  if (!checkManual()) return
  const fence = connectionFence()
  const selected = selectedDomains()
  const uploading = mode === 'upload'
  const verb = uploading ? '上传' : '下载'
  const confirm = await confirmDialog({
    title: `确认${verb}`,
    message: uploading ? '这将使用所选本地数据覆盖 WebDAV 云端备份，确定要继续吗？'
      : '这将使用 WebDAV 云端备份覆盖所选本地数据，确定要继续吗？',
    confirmButtonText: verb,
  })
  if (confirm && fence === connectionFence() && selected.join() === selectedDomains().join()) await run(mode, selected)
}
export const manualUploadBackup = () => manualDirection('upload')
export const manualDownloadBackup = () => manualDirection('download')
export const resolveWebDAVSync = async (choices: Record<string, WebDAVChoice>) => {
  if (!checkManual()) return
  const domains = status.pending.filter(row => choices[row.id]).map(domainForRow)
    .filter((domain): domain is Domain => domain !== undefined)
  await run('resolve', domains, false, choices)
}
