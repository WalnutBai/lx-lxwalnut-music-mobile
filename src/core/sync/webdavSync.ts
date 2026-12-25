import { AppState, type AppStateStatus } from 'react-native'
import { confirmDialog, toast } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { playDetailProfileShadowKeys } from '@/core/playDetailProfile'
import settingState from '@/store/setting/state'
import settingActions from '@/store/setting/action'
import { debounce } from '@/utils/common'
import { webdavSettingDomain, webdavSettingItemId, isIgnoredWebDAVItem, isWebDAVIgnoreItem, getWebDAVSettingScope, sameWebDAVSettingRevision, type WebDAVSettingScope } from './syncHelpers'
import { syncOrdinary } from './webdavOrdinarySync'
import { syncPlayStatsMonths } from './webdavStats'
import BackgroundTimer from 'react-native-background-timer'
import {
  clearSharedReads, canReuseSharedRead, contentTarget, getRecord, objectRecord, readTarget, safeWebDAVFailure,
  WebDAVSyncFailure, type WebDAVChoice,
  type WebDAVConflictRow, type WebDAVMode,
} from './webdavSharedState'
import { syncSharedPlaylists } from './webdavPlaylistSync'
import { claimQQCookieRenewal, syncSharedCookies, syncSharedSources, type QQCookiePlan, type QQPublication } from './webdavSharedItems'
import { WEBDAV_COOKIE_PLATFORMS, getRawWebDAVCookieState, type WebDAVCookiePlatform } from './webdavCookies'
import type { WebDAVCookieProof } from '@/core/platformAccount'
import type { WebDAVCookieIdentity } from './webdavCookieIntent'
import type { QQCommitRotation, QQRenewalSync, QQVerification } from '@/utils/musicSdk/tx/qqSession'
import { isWebDAVLocalDataReady } from './webdavReadiness'

type BackupData = LX.ConfigFile.AllDataV3['data']
type Domain = 'lists' | 'userApis' | 'cookies' | 'playStats' | 'settings' | 'themes' | 'images'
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
const failedDomains = new Set<Domain>()
let statsTimer: number | null = null
const stopStatsTimer = () => {
  if (statsTimer !== null) BackgroundTimer.clearTimeout(statsTimer)
  statsTimer = null
}
const queueDomains = (domains: Domain[]) => {
  if (!autoEnabled()) return
  for (const domain of [...domains, ...failedDomains]) if (enabled()[domain]) pendingDomains.add(domain)
  failedDomains.clear()
  if (!status.busy && pendingDomains.size) debouncedSync()
}
const queueStats = (immediate: boolean) => {
  if (!autoEnabled() || !enabled().playStats) return
  if (immediate) {
    stopStatsTimer()
    queueDomains(['playStats'])
  } else if (statsTimer === null) {
    statsTimer = BackgroundTimer.setTimeout(() => {
      statsTimer = null
      queueDomains(['playStats'])
    }, 2 * 60 * 60 * 1000) as unknown as number
  }
}

const pendingFences = new Map<string, string | undefined>()
const revision = new Map<Domain, number>()
const enabled = (): Record<Domain, boolean> => {
  const settings = settingState.setting
  return {
    lists: settings['sync.webdav.syncLists'],
    userApis: settings['sync.webdav.syncUserApis'],
    cookies: settings['sync.webdav.syncCookies'],
    playStats: settings['sync.webdav.syncPlayStats'],
    settings: settings['sync.webdav.syncSettings'],
    themes: settings['sync.webdav.syncThemes'],
    images: settings['sync.webdav.syncImages'],
  }
}
const selectedDomains = () => Object.entries(enabled()).filter(([, yes]) => yes).map(([domain]) => domain as Domain)
const autoEnabled = () => isWebDAVLocalDataReady() && settingState.setting['sync.webdav.autoSync'] &&
  !!settingState.setting['sync.webdav.url'] && selectedDomains().length > 0
const connectionFence = () => {
  const s = settingState.setting
  return JSON.stringify([s['sync.webdav.url'], s['sync.webdav.username'], s['sync.webdav.password'], s['sync.webdav.path']])
}
type QQProfile = Extract<WebDAVCookieProof, { status: 'valid' }>['profile']
type CookieWrite = { platform: WebDAVCookiePlatform; isCurrent: () => boolean; publication?: QQPublication }
const pendingCookieWrites = new Map<WebDAVCookiePlatform, CookieWrite>()
const canSyncCookies = () => settingState.setting['sync.webdav.autoSync'] &&
  !!settingState.setting['sync.webdav.url'] && enabled().cookies

const legacyReader = (s: LX.AppSetting, fence: string) => {
  let legacyRead: Promise<BackupData | undefined> | undefined
  return () => {
    if (fence !== connectionFence()) return Promise.resolve(undefined)
    return legacyRead ??= (async () => {
      const value = await readTarget(contentTarget(s, 'backup.json'))
      if (value.kind === 'missing') return
      const backup: unknown = JSON.parse(value.body)
      if (!objectRecord(backup) || backup.type !== 'allData_v3' || !objectRecord(backup.data))
        throw new WebDAVSyncFailure('旧版备份格式无效，已保留原数据')
      return backup.data as BackupData
    })()
  }
}
const proofFromCheck = (cookie: string, checked?: QQVerification<QQProfile>): WebDAVCookieProof | undefined =>
  checked?.status === 'valid' ? checked.profile.verifiedForWebDAV ? { status: 'valid', cookie, profile: checked.profile } : undefined
    : checked ? { status: checked.status === 'expired' ? 'invalid' : 'unavailable' } : undefined
const checkFromProof = (proof?: WebDAVCookieProof): QQVerification<QQProfile> | undefined =>
  proof?.status === 'valid' ? { status: 'valid', profile: { ...proof.profile, verifiedForWebDAV: true } }
    : proof ? { status: proof.status === 'invalid' ? 'expired' : 'error' } : undefined

type QQRead = Pick<QQCookiePlan, 'round' | 'current'>
const publicationContext = (
  target: ReturnType<typeof contentTarget>, sameTarget: () => boolean, finish: () => void,
  initial?: QQRead, deferredProof?: WebDAVCookieProof,
): Pick<QQRenewalSync<QQProfile>, 'publish' | 'finish'> => ({
  finish,
  publish(cookie, profile, stillCurrent, fresh) {
    finish()
    const current = () => sameTarget() && stillCurrent()
    if (!current()) return
    const proof = profile?.verifiedForWebDAV ? { status: 'valid' as const, cookie, profile } :
      !fresh && deferredProof?.status === 'valid' && deferredProof.cookie === cookie ? deferredProof : undefined
    if (!proof) return
    const round = !fresh && !status.busy && initial && canReuseSharedRead(target, initial.current) ? initial.round : undefined
    pendingCookieWrites.set('tx', { platform: 'tx', isCurrent: current, publication: { cookie, proof, round, isCurrent: current } })
    drainCookieWrites()
  },
})

export const prepareQQWebDAVRenewal = async (
  cookie: string, isCurrent: () => boolean, commit: QQCommitRotation, checked?: QQVerification<QQProfile>, identity?: WebDAVCookieIdentity,
): Promise<QQRenewalSync<QQProfile> | undefined> => {
  if (!canSyncCookies() || !isCurrent() || settingState.setting['common.tx_cookie_source'] === 'native') return
  const s = settingState.setting
  const fence = connectionFence()
  const target = contentTarget(s, 'cookies.json')
  const sameTarget = () => canSyncCookies() && fence === connectionFence()
  const current = () => sameTarget() && isCurrent()
  const finish = claimQQCookieRenewal(target, fence, current)
  let plan: QQCookiePlan | undefined
  try {
    const proof = proofFromCheck(cookie, checked)
    const result = await syncSharedCookies({
      target, legacy: contentTarget(s, 'accounts.json'), mode: 'sync', choices: {},
      isCurrent: current, getRevision: () => revision.get('cookies') ?? 0,
      readLegacyBackup: legacyReader(s, fence), scope: fence,
      qq: { kind: 'preflight', commit, identity, ...(proof ? { candidate: { cookie, proof } } : {}) },
    })
    plan = result.qq
    if (sameTarget() && (result.rows.length || status.pending.some(row => row.id === 'cookies:tx')))
      await loadWebDAVSyncStatus(new Set(['cookies']), 'tx')
  } catch { /* Cloud failure does not block local renewal. */ }
  if (!current()) { finish(); return }
  const adopted = checkFromProof(plan?.adoptedProof)
  return {
    conflict: plan?.direction === 'conflict',
    checked: checkFromProof(plan?.localProof),
    adoptedProfile: adopted?.status === 'valid' ? adopted.profile : undefined,
    remoteHash: plan && (plan.direction === 'equal' || plan.direction === 'upload' || (plan.direction === 'download' && adopted?.status === 'valid')) ? plan.remoteHash : undefined,
    deferredUpload: plan?.direction === 'upload' || (plan?.current.kind === 'missing' && adopted?.status === 'valid'),
    ...publicationContext(target, sameTarget, finish, plan, plan?.localProof),
  }
}
const cookieSettingKeys = new Set([
  'common.wy_cookie', 'common.wy_serpapi_key', 'common.tx_cookie', 'common.tx_cookie_source',
  'common.kg_cookie', 'common.xiaomi_cookie', 'common.xiaomi_service_token', 'sync.webdav.cookieIntents',
])
const sharedGroup = (row: WebDAVConflictRow) => row.group ?? row.id
const domainForRow = (row: WebDAVConflictRow): Exclude<Domain, 'playStats'> | undefined => {
  const key = sharedGroup(row)
  if (key.startsWith('cookies:')) return 'cookies'
  return key === 'lists' || key === 'userApis' || key === 'settings' || key === 'themes' || key === 'images' ? key : undefined
}
const keepSettingConflict = (
  row: WebDAVConflictRow, group: string, previous: WebDAVSettingScope, scope: WebDAVSettingScope,
) => !isWebDAVIgnoreItem(row.id) || (!isIgnoredWebDAVItem(row.id) &&
  sameWebDAVSettingRevision(row.id.slice(group.length + 1), previous, scope))
const mark = (domain: Domain, immediate = false) => {
  revision.set(domain, (revision.get(domain) ?? 0) + 1)
  if (status.pending.some(row => domainForRow(row) === domain)) {
    setStatus({ pendingRevision: status.pendingRevision + 1 })
  }
  if (domain === 'playStats') queueStats(immediate)
  else if (autoEnabled() && enabled()[domain]) queueDomains([domain])
}
export const markListsChanged = () => mark('lists')
const cookieWriteFence = (platform: WebDAVCookiePlatform) => {
  const fence = connectionFence()
  const target = contentTarget(settingState.setting, 'cookies.json')
  const raw = getRawWebDAVCookieState(platform, target.key)
  return () => canSyncCookies() && fence === connectionFence() && raw === getRawWebDAVCookieState(platform, target.key)
}
global.app_event.on('webdavCookieRenewed', (platform: WebDAVCookiePlatform) => {
  if (!canSyncCookies()) return
  pendingCookieWrites.set(platform, { platform, isCurrent: cookieWriteFence(platform) })
  drainCookieWrites()
})
global.app_event.on('webdavSyncChanged', (domain: Domain, immediate?: boolean) => {
  // Explicit theme events mean the custom theme registry/resources changed.
  if (domain !== 'themes' || !isIgnoredWebDAVItem('themes:pack')) mark(domain, immediate)
})
global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>, _values: Partial<LX.AppSetting>, origin?: 'webdav') => {
  const modified = keys.map(String)
  if (modified.some(key => ['sync.webdav.url', 'sync.webdav.username', 'sync.webdav.password', 'sync.webdav.path'].includes(key))) {
    clearSharedReads()
    pendingDomains.clear()
    pendingCookieWrites.clear()
    failedDomains.clear()
    stopStatsTimer()
    pendingFences.clear()
    setStatus({ pending: [], failures: [], pendingRevision: status.pendingRevision + 1 })
    void loadWebDAVSyncStatus()
    void triggerScheduledWebDAVSync()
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
  if (modified.includes('sync.webdav.autoSync')) {
    if (!autoEnabled()) { pendingDomains.clear(); pendingCookieWrites.clear(); failedDomains.clear(); stopStatsTimer() }
    else queueDomains(selectedDomains())
  }
  if (modified.some(key => key.startsWith('sync.webdav.sync'))) queueDomains(selectedDomains())
  const changedShadows = modified.filter(key => playDetailProfileShadowKeys.has(key))
  const onlyIgnoredShadows = changedShadows.length > 0 && changedShadows.every(key => isIgnoredWebDAVItem('settings:' + key))
  for (const domain of new Set(modified.filter(key => {
    if (key === 'playDetail.profiles' && onlyIgnoredShadows) return false
    const id = webdavSettingItemId(key)
    return !id || !isIgnoredWebDAVItem(id)
  }).map(webdavSettingDomain))) if (domain) mark(domain)
})

const filesFor = {
  lists: 'playlists.json', userApis: 'user_apis.json', cookies: 'cookies.json',
  settings: 'settings.json', playStats: 'play-history.json',
  themes: 'themes.zip', images: 'images.zip',
} satisfies Record<Domain, string>
export const loadWebDAVSyncStatus = async (domains: ReadonlySet<Domain> = new Set(['lists', 'userApis', 'cookies', 'settings', 'themes', 'images']), onlyCookie?: WebDAVCookiePlatform) => {
  if (!settingState.setting['sync.webdav.url']) return
  const fence = connectionFence()
  const s = settingState.setting
  const select = enabled()
  const refreshed: Domain[] = [...domains].filter(domain => domain !== 'playStats')
  if (!refreshed.length) return
  const entries = refreshed.flatMap<{ group: string; target: ReturnType<typeof contentTarget>; unit?: string }>(domain => !select[domain] ? [] :
    domain === 'cookies' ? (onlyCookie ? [onlyCookie] : WEBDAV_COOKIE_PLATFORMS).map(p => ({ group: 'cookies:' + p, target: contentTarget(s, filesFor.cookies), unit: 'cookies:' + p })) :
      [{ group: domain, target: contentTarget(s, filesFor[domain]), unit: undefined }])
  const records = await Promise.all(entries.map(async ({ group, target, unit }) => ({ group, record: await getRecord(target, unit) }))).catch(() => null)
  if (!records || fence !== connectionFence()) return
  const retained = status.pending.filter(row => { const domain = domainForRow(row); return domain && enabled()[domain] && (!refreshed.includes(domain) || (onlyCookie && sharedGroup(row) !== 'cookies:' + onlyCookie)) })
  const rows = [...retained, ...records.flatMap(({ group, record }) => {
    const conflicts = record.conflicts ?? []
    if (group !== 'settings' && group !== 'themes') return conflicts
    const scope = getWebDAVSettingScope(group)
    const previous = record.settingScope ?? { ignored: [], revisions: {} }
    return conflicts.filter(row => keepSettingConflict(row, group, previous, scope))
  })].filter(row => {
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

const finishSync = () => {
  setStatus({ busy: null })
  drainCookieWrites()
  // Only already queued edits are scheduled; failed work waits for a new trigger.
  if (autoEnabled() && pendingDomains.size) debouncedSync()
}

// The user can manage the device-only list even while offline, without starting a sync.
export const setIgnoredWebDAVSetting = async (id: string, ignored: boolean, expectedRevision?: number) => {
  if (status.busy || !isWebDAVIgnoreItem(id) ||
      (expectedRevision !== undefined && expectedRevision !== status.pendingRevision) ||
      (ignored && !status.pending.some(row => row.id === id))) return
  const domain = id.startsWith('settings:') ? 'settings' : 'themes'
  const setting = settingState.setting
  const oldList: string[] = setting['sync.webdav.ignoredSettings'] ?? []
  const oldRevisions: Record<string, number> = setting['sync.webdav.ignoredSettingRevisions'] ?? {}
  if (oldList.includes(id) === ignored) return
  const previousScope = getWebDAVSettingScope(domain)
  const nextList = ignored ? [...oldList, id].sort() : oldList.filter(key => key !== id)
  const before = status.pendingRevision
  setStatus({ busy: 'sync' })
  try {
    updateSetting({
      'sync.webdav.ignoredSettings': nextList,
      'sync.webdav.ignoredSettingRevisions': { ...oldRevisions, [id]: (oldRevisions[id] ?? 0) + 1 },
    }, 'webdav')
    try {
      await settingActions.flushSetting(true)
    } catch (error) {
      updateSetting({ 'sync.webdav.ignoredSettings': oldList, 'sync.webdav.ignoredSettingRevisions': oldRevisions }, 'webdav')
      await settingActions.flushSetting(true).catch(() => undefined)
      await loadWebDAVSyncStatus(new Set([domain]))
      throw error
    }
    revision.set(domain, (revision.get(domain) ?? 0) + 1)
    const preserve = status.pendingRevision === before
    const scope = getWebDAVSettingScope(domain)
    const pending = status.pending.filter(row => sharedGroup(row) !== domain ||
      keepSettingConflict(row, domain, previousScope, scope))
    if (!pending.some(row => sharedGroup(row) === domain)) pendingFences.delete(domain)
    setStatus({ pending, pendingRevision: status.pendingRevision + 1 })
    return { revision: status.pendingRevision, preserve,
      remaining: pending.map(row => row.id) }
  } finally {
    finishSync()
  }
}

const run = async (
  mode: Exclude<WebDAVMode, 'inspect'>,
  domains: Domain[],
  automatic = false,
  choices: Readonly<Record<string, WebDAVChoice>> = {},
  write?: CookieWrite,
  onResolvedQQ?: (resolved: NonNullable<Awaited<ReturnType<typeof syncSharedCookies>>['resolvedQQ']>) => void,
) => {
  if (status.busy || !settingState.setting['sync.webdav.url'] || !domains.length) return false
  const fence = connectionFence()
  const wanted = new Set(domains.filter(domain => enabled()[domain]))
  if (!wanted.size) return false
  if (!write) for (const domain of wanted) { pendingDomains.delete(domain); failedDomains.delete(domain) }
  if (wanted.has('playStats')) stopStatsTimer()
  const failures: string[] = []
  const rows: WebDAVConflictRow[] = []
  const s = settingState.setting
  const readLegacyBackup = legacyReader(s, fence)
  setStatus({ busy: mode === 'upload' || mode === 'download' ? mode : 'sync' })
  try {
    for (const domain of wanted) {
      const sameConnection = () => fence === connectionFence()
      const isCurrent = () => sameConnection() && enabled()[domain] && (!automatic || (write ? write.isCurrent() : autoEnabled()))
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
          // A normal Cookie phase consumes a pending exact QQ write instead of scheduling a second file round.
          const queued = mode === 'sync' && !write ? pendingCookieWrites.get('tx')?.publication : undefined
          if (mode === 'sync' && !write) pendingCookieWrites.clear()
          const publication = write?.publication ?? (queued?.isCurrent() ? { ...queued, round: undefined } : undefined)
          const result = await syncSharedCookies({
            target, legacy: contentTarget(s, 'accounts.json'), mode, choices, isCurrent, getRevision, readLegacyBackup, scope: fence,
            onlyCookie: write?.publication ? undefined : write?.platform,
            ...(publication ? { qq: { kind: 'publish', publication, only: !!write } } : {}),
          })
          rows.push(...result.rows)
          failures.push(...result.failures)
          if (result.resolvedQQ) onResolvedQQ?.(result.resolvedQQ)
          if (result.failures.length && autoEnabled() && isCurrent()) failedDomains.add(domain)
        } else if (domain === 'playStats') {
          const errors = await syncPlayStatsMonths({ target, mode, automatic, isCurrent, readLegacyBackup })
          failures.push(...errors.map(error => labels[domain] + '：' + error))
          if (errors.length && autoEnabled() && isCurrent()) failedDomains.add(domain)
        } else rows.push(...await syncOrdinary({ domain, target, mode, choices, isCurrent, getRevision, readLegacyBackup }))
      } catch (error) {
        failures.push(`${labels[domain]}：${safeWebDAVFailure(error)}`)
        if (autoEnabled() && isCurrent()) failedDomains.add(domain)
      }
    }
    if (fence !== connectionFence()) return false
    await loadWebDAVSyncStatus(wanted, write?.platform)
    if (fence !== connectionFence()) return false
    const nextPending = status.pending.filter(row => {
      const domain = domainForRow(row)
      return domain && enabled()[domain]
    })
    setStatus({
      pending: nextPending, failures,
    })
    if (!write && !failures.length && !nextPending.length && !rows.length) updateSetting({ 'sync.webdav.lastSyncTimeLists': Date.now() })
    if (!automatic) {
      if (failures.length) toast(failures[0], 'long')
      else if (!nextPending.length && !rows.length) {
        toast(mode === 'upload' ? 'WebDAV 备份上传成功' : mode === 'download' ? 'WebDAV 备份下载成功' : 'WebDAV 同步完成')
      }
    }
    return !failures.length
  } finally {
    finishSync()
  }
}

const drainCookieWrites = () => {
  if (status.busy || !canSyncCookies()) return
  for (const [platform, write] of pendingCookieWrites) {
    pendingCookieWrites.delete(platform)
    if (!write.isCurrent()) continue
    void run('sync', ['cookies'], true, {}, write).catch(() => {})
    return
  }
}

const debouncedSync = debounce(() => {
  if (!autoEnabled() || status.busy || !pendingDomains.size) return
  void run('sync', [...pendingDomains], true)
}, 15000)

export const triggerScheduledWebDAVSync = async () => {
  if (!autoEnabled()) return false
  if (status.busy) {
    queueDomains(selectedDomains())
    return true
  }
  return run('sync', selectedDomains(), true)
}

let appState = AppState.currentState
AppState.addEventListener('change', (next: AppStateStatus) => {
  const was = appState
  appState = next
  if (next === 'active' && was !== 'active') {
    queueDomains(['lists', 'userApis', 'cookies', 'settings'])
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
  const title = global.i18n.t(uploading ? 'setting_sync_webdav_overwrite_remote' : 'setting_sync_webdav_overwrite_local')
  const confirm = await confirmDialog({
    title,
    message: global.i18n.t(uploading ? 'setting_sync_webdav_overwrite_remote_confirm' : 'setting_sync_webdav_overwrite_local_confirm'),
    confirmButtonText: title,
  })
  if (confirm && fence === connectionFence() && selected.join() === selectedDomains().join()) await run(mode, selected)
}
export const manualUploadBackup = () => manualDirection('upload')
export const manualDownloadBackup = () => manualDirection('download')
export const resolveWebDAVSync = async (choices: Record<string, WebDAVChoice>, expectedRevision?: number) => {
  if ((expectedRevision !== undefined && expectedRevision !== status.pendingRevision) || !checkManual()) return
  const domains = status.pending.filter(row => choices[row.id]).map(domainForRow)
    .filter((domain): domain is Exclude<Domain, 'playStats'> => domain !== undefined)
  const fence = connectionFence()
  let selected: NonNullable<Awaited<ReturnType<typeof syncSharedCookies>>['resolvedQQ']> | undefined
  await run('resolve', domains, false, choices, undefined, result => { selected = result })
  if (!selected || fence !== connectionFence() || status.pending.some(row => row.id === 'cookies:tx')) return
  const current = selected
  const { resumeQQFromWebDAV } = await import('@/core/platformAccount')
  if (fence !== connectionFence()) return
  const target = contentTarget(settingState.setting, 'cookies.json')
  const sameTarget = () => canSyncCookies() && fence === connectionFence()
  const checked = checkFromProof(current.proof)
  if (checked?.status !== 'valid') return
  void resumeQQFromWebDAV(current.snapshot, checked, isCurrent => {
    const finish = sameTarget() ? claimQQCookieRenewal(target, fence, () => sameTarget() && isCurrent()) : () => {}
    return publicationContext(target, sameTarget, finish, current)
  })
}
