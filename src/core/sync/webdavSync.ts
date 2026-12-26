import { webDAVSyncLog } from '@/core/webdavMusic/logger'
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
  clearSharedReads, contentTarget, getRecord, objectRecord, readTarget, safeWebDAVFailure,
  WebDAVSyncFailure, type WebDAVChoice,
  type WebDAVConflictRow, type WebDAVMode,
} from './webdavSharedState'
import { syncSharedPlaylists } from './webdavPlaylistSync'
import { syncSharedCookies, syncSharedSources, type CookieOutcome, type CookiePublication } from './webdavSharedItems'
import { WEBDAV_COOKIE_PLATFORMS, getRawWebDAVCookieState, type WebDAVCookiePlatform } from './webdavCookies'
import type { WebDAVCookieProof } from '@/core/platformAccount'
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
const canSyncCookies = () => settingState.setting['sync.webdav.autoSync'] &&
  !!settingState.setting['sync.webdav.url'] && enabled().cookies
type CookieWrite = CookiePublication & { platform: WebDAVCookiePlatform }
const pendingCookieWrites = new Map<WebDAVCookiePlatform, CookieWrite>()
const renewalOwners = new Map<WebDAVCookiePlatform, {current: () => boolean; ready: boolean}>()
type CookieRound = Awaited<ReturnType<typeof syncSharedCookies>>
let activeCookieRound: { fence: string; full: boolean; platform?: WebDAVCookiePlatform; task: Promise<CookieRound> } | undefined
const cookieRound = async (options: Parameters<typeof syncSharedCookies>[0], fence: string): Promise<CookieRound> => {
  while (activeCookieRound) {
    const previous = activeCookieRound
    const result = await previous.task.catch(() => undefined)
    if (options.mode === 'sync' && !options.preflight && previous.fence === fence && previous.platform && result) {
      const outcome = result.outcomes?.[previous.platform]
      const owner = renewalOwners.get(previous.platform)
      if (outcome && owner?.current()) owner.ready = true
      if (!options.read && outcome?.read) options = { ...options, read: outcome.read }
    }
    if (options.preflight && previous.fence === fence && (previous.full || previous.platform === options.preflight) && result) {
      const outcome = result.outcomes?.[options.preflight]
      if (outcome && options.isCurrent() && outcome.raw === getRawWebDAVCookieState(options.preflight, options.target.key))
        return result
    }
  }
  if (!options.isCurrent()) throw new WebDAVSyncFailure('同步内容已变化，请重新查看')
  const task = Promise.resolve().then(() => syncSharedCookies(options))
  const current = { fence, full: options.mode === 'sync' && !options.onlyCookie && !options.preflight, platform: options.preflight, task }
  activeCookieRound = current
  const started = Date.now()
  const scope = options.preflight ? 'renewal_preflight' : options.onlyCookie ? 'renewal_writeback' : 'all'
  const platform = options.preflight ?? options.onlyCookie ?? 'all'
  webDAVSyncLog.info(`event=cookie_round status=start scope=${scope} platform=${platform} mode=${options.mode}`)
  try {
    const result = await task
    webDAVSyncLog.info(`event=cookie_round status=complete scope=${scope} platform=${platform} conflicts=${result.rows.length} failures=${result.failures.length} elapsed_ms=${Date.now() - started}`)
    return result
  } catch (error) {
    webDAVSyncLog.warn(`event=cookie_round status=failed scope=${scope} platform=${platform} reason=${safeWebDAVFailure(error)}`)
    throw error
  } finally { if (activeCookieRound === current) activeCookieRound = undefined }
}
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
let startupCookieRound: { fence: string; revision: number; task: Promise<CookieRound> } | undefined
// Cookie config itself is ready before the playlist/player storage hydration.
export const syncStartupCookies = () => {
  if (!canSyncCookies()) return Promise.resolve(undefined)
  const fence = connectionFence()
  if (startupCookieRound?.fence === fence) {
    webDAVSyncLog.info('event=startup_cookie status=reused')
    return startupCookieRound.task
  }
  webDAVSyncLog.info('event=startup_cookie status=start')
  const s = settingState.setting
  const task = cookieRound({
    target: contentTarget(s, 'cookies.json'), legacy: contentTarget(s, 'accounts.json'),
    mode: 'sync', choices: {}, isCurrent: () => canSyncCookies() && fence === connectionFence(),
    getRevision: () => revision.get('cookies') ?? 0, readLegacyBackup: legacyReader(s, fence),
  }, fence).then(async result => {
    await loadWebDAVSyncStatus(new Set(['cookies']))
    return result
  }).catch(error => ({ rows: [], failures: [safeWebDAVFailure(error)], outcomes: {} } satisfies CookieRound))
  startupCookieRound = { fence, revision: revision.get('cookies') ?? 0, task }
  return task
}
const currentCookieOutcome = (platform: WebDAVCookiePlatform, result?: CookieRound): CookieOutcome | undefined => {
  const outcome = result?.outcomes?.[platform]
  const target = contentTarget(settingState.setting, 'cookies.json')
  return outcome?.raw === getRawWebDAVCookieState(platform, target.key) ? outcome : undefined
}
const isCurrentStartupRound = () => canSyncCookies() && startupCookieRound?.fence === connectionFence() &&
  startupCookieRound.revision === (revision.get('cookies') ?? 0)
export const getStartupCookieOutcome = (platform: WebDAVCookiePlatform, result?: CookieRound) =>
  isCurrentStartupRound() ? currentCookieOutcome(platform, result) : undefined
export const prepareWebDAVCookieRenewal = async (platform: WebDAVCookiePlatform, isCurrent: () => boolean,
  proof?: WebDAVCookieProof, startup?: CookieRound, transition?: Pick<Parameters<typeof syncSharedCookies>[0], 'commit' | 'identity'>, resolved?: CookieOutcome) => {
  if (!canSyncCookies() || !isCurrent() || (platform === 'tx' && settingState.setting['common.tx_cookie_source'] === 'native')) return
  const s = settingState.setting
  const fence = connectionFence()
  const sameTarget = () => canSyncCookies() && fence === connectionFence()
  const target = contentTarget(s, 'cookies.json')
  const current = () => sameTarget() && isCurrent()
  const owner = {current, ready:false}
  const finish = () => { if (renewalOwners.get(platform) === owner) renewalOwners.delete(platform) }
  renewalOwners.set(platform, owner)
  let outcome = resolved?.raw === getRawWebDAVCookieState(platform, target.key) ? resolved : getStartupCookieOutcome(platform, startup)
  // Join an existing full comparison; defer its old upload. Later rounds skip
  // this platform until the renewal has published or released its claim.
  let attempted = !!startup?.failures.length && isCurrentStartupRound()
  const active = activeCookieRound
  if (!outcome && !attempted && active?.full && active.fence === fence) {
    const result = await active.task.catch(() => undefined)
    outcome = currentCookieOutcome(platform, result)
    attempted = !result || !!result.failures.length
  }
  if (current() && !attempted && (!outcome || (outcome.remoteHash === undefined && !outcome.conflict))) {
    try {
      const result = await cookieRound({
        target, legacy: contentTarget(s, 'accounts.json'), mode: 'sync', choices: {},
        isCurrent: current, getRevision: () => revision.get('cookies') ?? 0,
        preflight: platform, proof, ...transition, readLegacyBackup: legacyReader(s, fence),
      }, fence)
      await loadWebDAVSyncStatus(new Set(['cookies']), platform)
      if (sameTarget()) outcome = currentCookieOutcome(platform, result)
    } catch { /* A failed cloud read must not block a local renewal. */ }
  }
  if (!current()) {
    finish()
    if (!isCurrent()) return
    outcome = undefined
  } else owner.ready = true
  return {
    ...(outcome ?? { conflict: false, remoteHash: undefined, proof: undefined, raw: '' }),
    sameTarget, finish,
    publish(cookie: string, verified?: WebDAVCookieProof, stillCurrent = () => true, fresh = false) {
      finish()
      if (!sameTarget() || !stillCurrent()) return
      const supplied = verified?.status === 'valid' && verified.cookie === cookie ? verified :
        outcome?.proof?.status === 'valid' && outcome.proof.cookie === cookie ? outcome.proof : undefined
      const previousId = (outcome?.proof?.status === 'valid' ? outcome.proof.profile.verifiedAccountId : undefined) ?? transition?.identity?.accountId
      const sameIdentity = !previousId || supplied?.status === 'valid' && supplied.profile.verifiedAccountId === previousId
      if (!sameIdentity) return
      publishWebDAVCookieRenewal(platform, supplied, outcome?.remoteHash, fresh ? undefined : outcome?.read)
    },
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
export const publishWebDAVCookieRenewal = (platform: WebDAVCookiePlatform, proof?: WebDAVCookieProof, observedRemote?: string, read?: CookiePublication['read']) => {
  if (!canSyncCookies()) return
  webDAVSyncLog.info(`event=cookie_writeback status=queued platform=${platform} busy=${!!status.busy}`)
  pendingCookieWrites.set(platform, { platform, isCurrent: cookieWriteFence(platform), proof, observedRemote, read })
  drainCookieWrites()
}
global.app_event.on('webdavCookieRenewed', publishWebDAVCookieRenewal)
global.app_event.on('webdavSyncChanged', (domain: Domain, immediate?: boolean) => {
  // Explicit theme events mean the custom theme registry/resources changed.
  if (domain !== 'themes' || !isIgnoredWebDAVItem('themes:pack')) mark(domain, immediate)
})
global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>, _values: Partial<LX.AppSetting>, origin?: 'webdav') => {
  const modified = keys.map(String)
  if (modified.includes('sync.webdav.autoSync') || modified.includes('sync.webdav.syncCookies')) startupCookieRound = undefined
  if (modified.some(key => ['sync.webdav.url', 'sync.webdav.username', 'sync.webdav.password', 'sync.webdav.path'].includes(key))) {
    startupCookieRound = undefined
    clearSharedReads()
    pendingDomains.clear()
    pendingCookieWrites.clear()
    renewalOwners.clear()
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
  onResolved?: (outcomes: CookieRound['outcomes']) => void,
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
  const started = Date.now()
  let completed = false
  const trigger = write ? 'renewal' : automatic ? 'automatic' : 'manual'
  webDAVSyncLog.info(`event=sync_round status=start mode=${mode} trigger=${trigger} domains=${[...wanted].join(',')}`)
  try {
    for (const domain of wanted) {
      const sameConnection = () => fence === connectionFence()
      const isCurrent = () => sameConnection() && enabled()[domain] && (!automatic || (write ? write.isCurrent() : autoEnabled()))
      const getRevision = () => revision.get(domain) ?? 0
      const target = contentTarget(s, filesFor[domain])
      if (!isCurrent()) {
        webDAVSyncLog.info(`event=sync_domain status=skipped domain=${domain} reason=configuration_changed`)
        continue
      }
      const startedDomain = Date.now(), beforeFailures = failures.length, beforeConflicts = rows.length
      try {
        if (domain === 'lists') rows.push(...await syncSharedPlaylists({
          target, legacy: contentTarget(s, 'lists.json'), mode, choices, isCurrent, getRevision, readLegacyBackup,
        }))
        else if (domain === 'userApis') rows.push(...await syncSharedSources({
          target, legacy: contentTarget(s, 'settings.json'), mode, choices, isCurrent, getRevision, readLegacyBackup,
        }))
        else if (domain === 'cookies') {
          const publications: Partial<Record<WebDAVCookiePlatform, CookiePublication>> = {}
          if (mode === 'sync' && !write) {
            for (const [platform, pending] of pendingCookieWrites) {
              pendingCookieWrites.delete(platform)
              if (pending.isCurrent()) publications[platform] = { ...pending, read: undefined }
            }
          }
          const result = await cookieRound({
            target, legacy: contentTarget(s, 'accounts.json'), mode, choices, isCurrent, getRevision, readLegacyBackup, onlyCookie: write?.platform,
            proof: write?.proof, observedRemote: write?.observedRemote, read: write?.read, publications,
            skip: !write && mode === 'sync' ? platform => {
              const owner = renewalOwners.get(platform)
              return !publications[platform] && !!owner?.ready && owner.current()
            } : undefined,
            defer: !write && mode === 'sync' ? platform => !!renewalOwners.get(platform)?.current() : undefined,
          }, fence)
          rows.push(...result.rows)
          failures.push(...result.failures)
          if (mode === 'resolve') onResolved?.(result.outcomes)
          if (result.failures.length && autoEnabled() && isCurrent()) failedDomains.add(domain)
        } else if (domain === 'playStats') {
          const errors = await syncPlayStatsMonths({ target, mode, automatic, isCurrent, readLegacyBackup })
          failures.push(...errors.map(error => labels[domain] + '：' + error))
          if (errors.length && autoEnabled() && isCurrent()) failedDomains.add(domain)
        } else rows.push(...await syncOrdinary({ domain, target, mode, choices, isCurrent, getRevision, readLegacyBackup }))
      } catch (error) {
        const reason = safeWebDAVFailure(error)
        failures.push(`${labels[domain]}：${reason}`)
        webDAVSyncLog.warn(`event=sync_domain status=failed domain=${domain} reason=${reason}`)
        if (autoEnabled() && isCurrent()) failedDomains.add(domain)
      } finally {
        webDAVSyncLog.info(`event=sync_domain status=complete domain=${domain} conflicts=${rows.length - beforeConflicts} failures=${failures.length - beforeFailures} elapsed_ms=${Date.now() - startedDomain}`)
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
    completed = true
    return !failures.length
  } finally {
    webDAVSyncLog.info(`event=sync_round status=${completed ? 'complete' : 'aborted'} mode=${mode} trigger=${trigger} conflicts=${rows.length} failures=${failures.length} elapsed_ms=${Date.now() - started}`)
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

export const triggerHomeWebDAVSync = async () => {
  if (!autoEnabled()) return false
  const startup = startupCookieRound
  const result = await startup?.task
  const attempted = startup === startupCookieRound && isCurrentStartupRound() && result &&
    (result.failures.length > 0 || WEBDAV_COOKIE_PLATFORMS.every(platform => currentCookieOutcome(platform, result)))
  if (!autoEnabled()) return false
  if (attempted) {
    pendingDomains.delete('cookies')
    failedDomains.delete('cookies')
  }
  const domains = selectedDomains().filter(domain => domain !== 'cookies' || !attempted)
  const busy = !!status.busy
  if (busy) queueDomains(domains)
  if (attempted && result.failures.length) failedDomains.add('cookies')
  return busy ? true : run('sync', domains, true)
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
  let resolved: CookieRound['outcomes'] | undefined
  await run('resolve', domains, false, choices, undefined, value => { resolved = value })
  if (!resolved || fence !== connectionFence()) return
  const { resumePlatformCookieRenewal } = await import('@/core/platformAccount')
  if (fence !== connectionFence()) return
  for (const platform of WEBDAV_COOKIE_PLATFORMS) {
    const outcome = resolved[platform]
    if (choices['cookies:' + platform] && outcome && !status.pending.some(row => row.id === 'cookies:' + platform) &&
        currentCookieOutcome(platform, { outcomes: resolved, rows: [], failures: [] }))
      void resumePlatformCookieRenewal(platform, outcome)
  }
}
