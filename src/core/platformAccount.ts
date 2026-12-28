import { applyWyPlaylistSessionRotation, capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import { createManualCookieReplacement, type ManualCookieResult } from './manualCookieReplacement'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import { AppState } from 'react-native'
import settingState from '@/store/setting/state'
import { normalizeWyCookie, sanitizeCookie, sanitizeCookieWithLog } from '@/utils/cookie'
import wyUser from '@/utils/musicSdk/wy/user'
import { requestQQCredentialRenewal } from '@/utils/musicSdk/tx/login'
import {
  fingerprintQQMusicKey,
  normalizeQQCookie,
  QQAuthenticationError,
  QQ_CHECK_INTERVAL,
  readQQCookie,
} from '@/utils/musicSdk/tx/qqCookie'
import { createQQSession, type QQCheckTrigger, type QQVerification } from '@/utils/musicSdk/tx/qqSession'
import { bindQQSession } from '@/utils/musicSdk/tx/qqSessionAccess'
import settingActions from '@/store/setting/action'
import txUser from '@/utils/musicSdk/tx/user'
import kgUser from '@/utils/musicSdk/kg/user'
import { toMD5 } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { createLog, LOG_SOURCE, txLog } from '@/utils/log'
import { enqueueWyCookieNativeSync } from '@/utils/wyCookieNativeSync'
import { cookieIntentPatch, currentCookieIntent, renewalCookieIntentPatch, type WebDAVCookieIdentity } from './sync/webdavCookieIntent'

type PlatformAccountId = 'wy' | 'tx' | 'kg'
export type PlatformCookieStatus =
  | 'loggedOut'
  | 'unchecked'
  | 'incomplete'
  | 'checking'
  | 'valid'
  | 'expired'
  | 'error'

interface PlatformAccountProfile {
  name: string
  avatar: string
  userId?: string
  verifiedForWebDAV?: true
  verifiedAccountId?: string
}

interface PlatformAccountRecord {
  cookieHash: string
  status: Exclude<PlatformCookieStatus, 'loggedOut' | 'unchecked'>
  profile: PlatformAccountProfile | null
  verifiedForWebDAV?: true
}

export interface PlatformAccountView {
  status: PlatformCookieStatus
  profile: PlatformAccountProfile | null
}

const STORAGE_KEY = 'platform_account_profiles_v1'
const records: Partial<Record<PlatformAccountId, PlatformAccountRecord>> = {}
const exactVerifiedIdentity = (record: PlatformAccountRecord | undefined, hash: string) =>
  record?.cookieHash === hash && record.verifiedForWebDAV ? record.profile?.verifiedAccountId : undefined
const listeners = new Set<() => void>()
let loadPromise: Promise<void> | null = null
let startupCheckStarted = false
let startupCookieReady: Promise<Awaited<ReturnType<typeof import('./sync/webdavSync').syncStartupCookies>>> | undefined
export const waitForStartupCookieSync = () => startupCookieReady
const startupOutcome = async (platform: PlatformAccountId, result?: Awaited<NonNullable<typeof startupCookieReady>>) =>
  result ? (await import('./sync/webdavSync')).getStartupCookieOutcome(platform, result) : undefined
const checkSeq = new Map<PlatformAccountId, number>()
const notifiedCookieUnavailable = new Set<string>()
const notifyCookieUnavailable = (platform: PlatformAccountId, cookieHash: string) => {
  const key = platform + ':' + cookieHash
  if (notifiedCookieUnavailable.has(key)) return
  notifiedCookieUnavailable.add(key)
  global.app_event.webdavSyncChanged('cookies')
}
const clearCookieUnavailable = (platform: PlatformAccountId, cookieHash: string) => {
  notifiedCookieUnavailable.delete(platform + ':' + cookieHash)
}

const emitUpdate = () => {
  for (const listener of listeners) listener()
}

const getCookie = (platform: PlatformAccountId) => {
  const key = `common.${platform}_cookie` as
    | 'common.wy_cookie'
    | 'common.tx_cookie'
    | 'common.kg_cookie'
  return platform === 'tx'
    ? normalizeQQCookie(settingState.setting[key])
    : sanitizeCookieWithLog(settingState.setting[key], `account/${platform}`) || ''
}

const loadRecords = async () => {
  if (loadPromise) return loadPromise
  loadPromise = AsyncStorage.getItem(STORAGE_KEY)
    .then((value) => {
      if (!value) return
      const parsed = JSON.parse(value) as Partial<Record<PlatformAccountId, PlatformAccountRecord>>
      Object.assign(records, parsed)
      emitUpdate()
    })
    .catch(() => {})
  return loadPromise
}

const saveRecords = async () => {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(records)).catch(() => {})
}

const isExpiredError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  return /过期|无效|未设置|缺少\s*(?:userid|token)|Cookie中未找到/i.test(message)
}

const fetchAccount = async (platform: Exclude<PlatformAccountId, 'tx'>, cookie: string) => {
  switch (platform) {
    case 'wy':
      return wyUser.getUserInfo(cookie) as Promise<PlatformAccountProfile>
    case 'kg':
      return kgUser.getUserInfo(cookie) as Promise<PlatformAccountProfile>
  }
}

const getPlatformAccountView = (
  platform: PlatformAccountId,
  cookie = getCookie(platform)
): PlatformAccountView => {
  /*
    2026-11-05 fix for "the status stays on `unchecked` forever":
    `checkPlatformAccount` stores the hash of the SANITIZED cookie, while callers
    (`MyPage` -> `usePlatformAccount('wy', wyCookie)`) pass the RAW setting value (the 36KB kind).
    The two hashes can never match, so the status never leaves `unchecked`.
    Normalize here so the read path uses the same normalization as the write path.
  */
  const normalized = platform === 'tx' ? normalizeQQCookie(cookie) : sanitizeCookie(cookie)
  if (!normalized) return { status: 'loggedOut', profile: null }
  const record = records[platform]
  if (!record || record.cookieHash !== toMD5(normalized)) {
    return { status: 'unchecked', profile: null }
  }
  return { status: record.status, profile: record.profile }
}

const checkLegacyPlatformAccount = async (
  platform: Exclude<PlatformAccountId, 'tx'>,
  account: ReturnType<typeof capturePlaylistAccount>,
  cookie: string
) => {
  await loadRecords()
  if (!isCurrentPlaylistAccount(account) || getCookie(platform) !== cookie) return
  if (!cookie) {
    checkSeq.set(platform, (checkSeq.get(platform) ?? 0) + 1)
    delete records[platform]
    await saveRecords()
    emitUpdate()
    return
  }

  const cookieHash = toMD5(cookie)
  const seq = (checkSeq.get(platform) ?? 0) + 1
  checkSeq.set(platform, seq)
  /*
    Cookie refresh log requested by the user on 2026-11-05: log a SUMMARY only (length plus the
    first 8 chars of the hash), never the cookie itself. Filter Logcat by `[ACCOUNT]` to see when
    each platform was checked, which platform, and the outcome.
  */
  console.log(
    `[ACCOUNT] check_start platform=${platform} cookie_len=${cookie.length} hash=${cookieHash.slice(0, 8)}`
  )
  const previous = records[platform]
  records[platform] = {
    cookieHash,
    status: 'checking',
    ...(exactVerifiedIdentity(previous, cookieHash) ? { verifiedForWebDAV: true } : {}),
    profile: previous?.profile ?? null,
  }
  emitUpdate()

  try {
    const profile = await fetchAccount(platform, cookie)
    if (
      checkSeq.get(platform) !== seq ||
      !isCurrentPlaylistAccount(account) ||
      getCookie(platform) !== cookie
    ) {
      console.log(`[ACCOUNT] check_discarded platform=${platform} seq=${seq} reason=stale_result`)
      return
    }
    const sameAccount = Boolean(
      previous?.profile?.userId && profile.userId && previous.profile.userId === profile.userId
    )
    console.log(
      `[ACCOUNT] check_ok platform=${platform} userId=${profile.userId ?? '-'} name=${profile.name ?? '-'}`
    )
    const verifiedAccountId = exactVerifiedIdentity(records[platform], cookieHash)
    records[platform] = {
      cookieHash,
      status: 'valid',
      ...(verifiedAccountId ? { verifiedForWebDAV: true } : {}),
      profile: {
        name: profile.name || (sameAccount ? previous?.profile?.name : '') || '',
        avatar: profile.avatar || (sameAccount ? previous?.profile?.avatar : '') || '',
        userId: profile.userId || (sameAccount ? previous?.profile?.userId : undefined),
        verifiedAccountId,
      },
    }
    clearCookieUnavailable(platform, cookieHash)
  } catch (error) {
    if (
      checkSeq.get(platform) !== seq ||
      !isCurrentPlaylistAccount(account) ||
      getCookie(platform) !== cookie
    ) {
      console.log(`[ACCOUNT] check_discarded platform=${platform} seq=${seq} reason=stale_error`)
      return
    }
    const status = isExpiredError(error) ? 'expired' : 'error'
    console.warn(
      `[ACCOUNT] check_failed platform=${platform} status=${status} reason=${
        error instanceof Error ? error.message : String(error)
      }`
    )
    const verifiedAccountId = exactVerifiedIdentity(records[platform], cookieHash)
    records[platform] = {
      cookieHash,
      status,
      ...(verifiedAccountId ? { verifiedForWebDAV: true } : {}),
      profile: records[platform]?.profile ? { ...records[platform].profile!, verifiedAccountId } : null,
    }
    if (status === 'expired') notifyCookieUnavailable(platform, cookieHash)
  }
  if (JSON.stringify(previous) !== JSON.stringify(records[platform])) await saveRecords()
  emitUpdate()
}

const checking = new Map<
  PlatformAccountId,
  {
    version: number
    cookie: string
    task: Promise<void>
  }
>()

export const checkPlatformAccount = (platform: PlatformAccountId): Promise<void> => {
  if (startupCookieReady) return startupCookieReady.then(async result => {
    const proof = await startupOutcome(platform, result)
    if (proof?.conflict) return
    if (proof?.proof?.status === 'valid' && proof.proof.cookie === getCookie(platform)) return
    await checkPlatformAccountNow(platform)
  })
  return checkPlatformAccountNow(platform)
}
const checkPlatformAccountNow = (platform: PlatformAccountId): Promise<void> => {
  if (platform === 'tx')
    return loadRecords()
      .then(() => qqAccount.run('verify'))
      .then(() => {})
  const account = capturePlaylistAccount(platform)
  const cookie = getCookie(platform)
  const current = checking.get(platform)
  if (current?.version === account.version && current.cookie === cookie) return current.task
  const task = checkLegacyPlatformAccount(platform, account, cookie).finally(() => {
    if (checking.get(platform)?.task === task) checking.delete(platform)
  })
  checking.set(platform, { version: account.version, cookie, task })
  return task
}

let writingQQCookie = false
const writeQQCookie = (
  cookie: string,
  source = settingState.setting['common.tx_cookie_source'],
  origin?: 'webdav',
  intent: Partial<LX.AppSetting> = {},
) => {
  writingQQCookie = true
  try {
    updateSetting({
      'common.tx_cookie': normalizeQQCookie(cookie),
      'common.tx_cookie_source': cookie ? source : '',
      ...intent,
    }, origin)
    settingActions.flushSetting()
  } finally {
    writingQQCookie = false
  }
}

const qqAccount = createQQSession<PlatformAccountProfile>({
  getCookie: () => settingState.setting['common.tx_cookie'],
  getLoginSource: () => settingState.setting['common.tx_cookie_source'] || undefined,
  writeCookie: (cookie, sharedPublication, observedRemote, targetChanged) => {
    const intent = targetChanged ? {} : renewalCookieIntentPatch('tx', normalizeQQCookie(settingState.setting['common.tx_cookie']),
      normalizeQQCookie(cookie), observedRemote)
    writeQQCookie(cookie, undefined, sharedPublication || intent['sync.webdav.cookieIntents'] ? 'webdav' : undefined, intent)
  },
  async verify(cookie, mode) {
    const { loginSource, refreshKey, musickey } = readQQCookie(cookie)
    const configuredSource = settingState.setting['common.tx_cookie_source']
    const isolated = settingState.setting['sync.webdav.syncCookies'] && !!musickey &&
      !refreshKey && configuredSource !== 'native' &&
      (configuredSource === 'web' || loginSource === 'web')
    const profile = await txUser.getUserInfo(cookie, isolated ? 'manual' : mode)
    return { name: profile.name, avatar: profile.avatar, userId: profile.uin, verifiedAccountId: profile.verifiedAccountId,
      ...(isolated ? { verifiedForWebDAV: true } : {}),
    }
  },
  renew: requestQQCredentialRenewal,
  async beforeRenew(snapshot, isCurrent, commit, checked) {
    const startup = await startupCookieReady
    const { prepareWebDAVCookieRenewal } = await import('./sync/webdavSync')
    await loadRecords()
    const proof: WebDAVCookieProof | undefined = checked?.status === 'valid' && checked.profile.verifiedForWebDAV
      ? { status: 'valid', cookie: snapshot.cookie, profile: checked.profile } : undefined
    const prepared = await prepareWebDAVCookieRenewal('tx', isCurrent, proof, startup, {
      commit, identity: rememberedIdentity('tx', snapshot.cookie),
    })
    if (!prepared) return
    const selected = prepared.proof?.status === 'valid'
      ? { ...prepared.proof.profile, verifiedForWebDAV: true as const } : undefined
    const currentCookie = getCookie('tx')
    const selectedMatches = selected && prepared.proof?.status === 'valid' && prepared.proof.cookie === currentCookie
    return {
      ...prepared,
      checked: selectedMatches ? { status: 'valid' as const, profile: selected! } : undefined,
      adoptedProfile: selectedMatches && currentCookie !== snapshot.cookie ? selected : undefined,
      publish(cookie, profile, stillCurrent, fresh) {
        prepared.publish(cookie, profile?.verifiedForWebDAV ? { status: 'valid', cookie, profile } : undefined, stillCurrent, fresh)
      },
    }
  },
  onCheckResult(trigger, snapshot, active, result) {
    if (result.skipped && result.reason !== 'unknown') return
    const sameAccount = active.accountVersion === snapshot.accountVersion
    const status = sameAccount ? getPlatformAccountView('tx', active.cookie).status : 'stale'
    txLog?.info?.(
      'qq_check_result',
      `trigger=${trigger} status=${status} result=${result.success ? 'renewed' : (result.reason ?? 'checked')} old_key=${fingerprintQQMusicKey(readQQCookie(snapshot.cookie).musickey)} active_key=${sameAccount ? fingerprintQQMusicKey(readQQCookie(active.cookie).musickey) : '-'}`
    )
  },
  setStatus(snapshot, status, profile, previousCookie, sharedPublication) {
    const previousRecord = records.tx
    const cookieHash = toMD5(snapshot.cookie)
    if (status === 'loggedOut') delete records.tx
    else {
      const hash = cookieHash
      const record = records.tx
      const existing =
        record?.cookieHash === (previousCookie ? toMD5(previousCookie) : hash) ? record : undefined
      if (status === 'checking' && existing?.status === 'valid') return
      const verifiedAccountId = profile?.verifiedAccountId ?? exactVerifiedIdentity(existing, hash)
      records.tx = {
        cookieHash: hash,
        status: previousCookie && existing?.status === 'valid' ? 'valid' : status,
        profile: profile || existing?.profile ? {
          ...(profile ?? existing!.profile!), verifiedAccountId,
        } : null,
        ...(verifiedAccountId || (status === 'valid' && profile?.verifiedForWebDAV) ? { verifiedForWebDAV: true } : {}),
      }
    }
    if (JSON.stringify(previousRecord) === JSON.stringify(records.tx)) return
    if (status !== 'checking') void saveRecords()
    emitUpdate()
    if (status === 'valid') clearCookieUnavailable('tx', cookieHash)
    else if (!sharedPublication && (status === 'error' || status === 'expired')) notifyCookieUnavailable('tx', cookieHash)
    if (!sharedPublication && status === 'valid' && records.tx?.verifiedForWebDAV &&
        (!previousRecord?.verifiedForWebDAV || previousRecord.status !== 'valid' || previousRecord.cookieHash !== records.tx.cookieHash)) {
      if (currentCookieIntent('tx')?.kind === 'renewal') global.app_event.emit('webdavCookieRenewed', 'tx')
      else global.app_event.webdavSyncChanged('cookies')
    }
  },
})

const checkQQAccount = async (trigger: QQCheckTrigger) => {
  await loadRecords()
  const result = await startupCookieReady
  const outcome = await startupOutcome('tx', result)
  if (outcome?.conflict) return { success: false, skipped: true, reason: 'conflict' }
  const proof = outcome?.proof
  return qqAccount.run(trigger, undefined, proof?.status === 'valid' && proof.cookie === getCookie('tx')
    ? { checked: { status: 'valid', profile: { ...proof.profile, verifiedForWebDAV: true } } } : undefined)
}

export const commitWebDAVAccountRotation = (platform: PlatformAccountId, cookie: string, sameAccount: boolean, apply: () => void) => {
  if (sameAccount && platform === 'tx') qqAccount.rotateExternal(cookie, apply)
  else if (sameAccount && platform === 'wy') applyWyPlaylistSessionRotation(capturePlaylistAccount('wy'), cookie, apply)
  else apply()
}

export const resumePlatformCookieRenewal = async (platform: PlatformAccountId, outcome: import('./sync/webdavSharedItems').CookieOutcome) => {
  const cookie = getCookie(platform)
  if (!cookie) return
  const proof = outcome.proof
  if (platform === 'tx' && proof?.status === 'valid' && proof.cookie === cookie) {
    const { prepareWebDAVCookieRenewal } = await import('./sync/webdavSync')
    const snapshot = qqAccount.observe()
    const sync = await prepareWebDAVCookieRenewal('tx', () => qqAccount.isCurrent(snapshot), proof, undefined, undefined, outcome)
    if (!qqAccount.isCurrent(snapshot)) { sync?.finish(); return }
    await qqAccount.resume(snapshot, { status: 'valid', profile: { ...proof.profile, verifiedForWebDAV: true } },
      sync ? { ...sync, publish(value, profile, current, fresh) {
        sync.publish(value, profile?.verifiedForWebDAV ? { status: 'valid', cookie: value, profile } : undefined, current, fresh)
      } } : undefined)
  } else if (platform === 'wy') void wyUser.refreshLoginToken(cookie, true, undefined, outcome)
}

export const renewCurrentQQAccount = () => checkQQAccount('manual')

const registerQQAccount = () => {
  bindQQSession(qqAccount)
  let version = qqAccount.observe().version
  global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>, _values, origin) => {
    if (!keys.includes('common.tx_cookie') && !keys.includes('common.tx_cookie_source')) return
    const next = qqAccount.observe()
    if (next.version === version) return
    version = next.version
    if (writingQQCookie || origin === 'webdav') return
    delete records.tx
    emitUpdate()
    void checkQQAccount('cookie')
  })
  global.app_event.on('tx-cookie-set', (cookie: string, source?: 'web' | 'native') => {
    cancelManualCookieReplacement('tx')
    if (!cookie) { void clearManualPlatformCookie('tx'); return }
    writeQQCookie(cookie, source ?? '', undefined, cookieIntentPatch('tx', { kind: 'login' }))
    void checkQQAccount('cookie')
  })
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void checkQQAccount('foreground')
  })
  setInterval(() => {
    if (AppState.currentState === 'active') void checkQQAccount('hourly')
  }, QQ_CHECK_INTERVAL)
}

const registeredCookieEvents = new Set<PlatformAccountId>()
const registerCookiePersistence = (
  platform: Exclude<PlatformAccountId, 'tx'>,
  settingKey: 'common.wy_cookie' | 'common.kg_cookie'
) => {
  if (registeredCookieEvents.has(platform)) return
  registeredCookieEvents.add(platform)
  type RenewalContext = { proof?: WebDAVCookieProof; observedRemote?: string; sameTarget?: () => boolean; publish?: (cookie: string, proof?: WebDAVCookieProof) => void }
  type CookieEvent = { on: (event: string, handler: (cookie: string, reason?: 'login' | 'renewal', before?: string, context?: RenewalContext) => void) => void }
  ;(global.app_event as unknown as CookieEvent).on(`${platform}-cookie-set`, (cookie, reason, before, context) => {
    if (platform === 'wy' && !cookie) cancelManualCookieReplacement('wy')
    const targetChanged = context?.sameTarget?.() === false
    const renewed = !targetChanged && reason === 'renewal' && before
      ? renewalCookieIntentPatch(platform, sanitizeCookie(platform === 'wy' ? normalizeWyCookie(before) : before),
        sanitizeCookie(platform === 'wy' ? normalizeWyCookie(cookie) : cookie), context?.observedRemote)
      : {}
    const writeback = !!renewed['sync.webdav.cookieIntents']
    updateSetting({ [settingKey]: cookie, ...(reason === 'login' ? cookieIntentPatch(platform, { kind: 'login' }) : renewed) } as Partial<LX.AppSetting>,
      writeback || targetChanged ? 'webdav' : undefined)
    const proof = context?.proof
    if (proof?.status === 'valid' && proof.cookie === getCookie(platform)) {
      records[platform] = { cookieHash: toMD5(proof.cookie), status: 'valid', verifiedForWebDAV: true, profile: proof.profile }
      checkSeq.set(platform, (checkSeq.get(platform) ?? 0) + 1)
      void saveRecords()
      emitUpdate()
    }
    if (writeback) {
      if (context?.publish) {
        if (proof?.status === 'valid') context.publish(cookie, proof)
      } else global.app_event.emit('webdavCookieRenewed', platform)
    }
    if (cookie && !proof) void checkPlatformAccount(platform)
  })
}

const manualReplacement = createManualCookieReplacement<PlatformAccountId>()

export const cancelManualCookieReplacement = manualReplacement.cancel

export type WebDAVCookieProof = { status: 'valid'; cookie: string; profile: PlatformAccountProfile } |
  { status: 'invalid' | 'unavailable' }

const fetchIsolatedAccount = async (platform: PlatformAccountId, cookie: string): Promise<PlatformAccountProfile> => {
  if (platform !== 'tx') {
    const profile = await (platform === 'wy' ? wyUser.getUserInfo(cookie, true) : kgUser.getUserInfo(cookie, true))
    return { ...profile, verifiedAccountId: profile.userId ? String(profile.userId) : undefined }
  }
  const info = await txUser.getUserInfo(cookie, 'manual')
  return { name: info.name, avatar: info.avatar, userId: info.uin, verifiedAccountId: info.verifiedAccountId }
}

export const verifyWebDAVCookieCandidate = async (platform: PlatformAccountId, cookie: string, isCurrent = () => true): Promise<WebDAVCookieProof> => {
  const account = capturePlaylistAccount(platform)
  if (platform !== 'tx') {
    await loadRecords()
    const hash = toMD5(cookie)
    const existing = records[platform]
    if (existing?.cookieHash === hash && existing.status === 'valid' && existing.verifiedForWebDAV && existing.profile?.verifiedAccountId) {
      return { status: 'valid', cookie, profile: existing.profile }
    }
  }
  try {
    const profile = await fetchIsolatedAccount(platform, cookie)
    if (getCookie(platform) === cookie && isCurrent()) {
      await loadRecords()
      if (getCookie(platform) === cookie && isCurrent() && isCurrentPlaylistAccount(account)) {
        const previous = records[platform]
        const cookieHash = toMD5(cookie)
        const next: PlatformAccountRecord = { cookieHash, status: 'valid', verifiedForWebDAV: true, profile }
        if (JSON.stringify(previous) !== JSON.stringify(next)) {
          checkSeq.set(platform, (checkSeq.get(platform) ?? 0) + 1)
          records[platform] = next
          emitUpdate()
          await saveRecords()
        }
      }
    }
    return { status: 'valid', cookie, profile }
  } catch (error) {
    return { status: (platform === 'tx' ? error instanceof QQAuthenticationError : isExpiredError(error)) ? 'invalid' : 'unavailable' }
  }
}

export const rememberedIdentity = (platform: PlatformAccountId, raw: string): WebDAVCookieIdentity | undefined => {
  const record = records[platform]
  const cookie = normalizeCandidate(platform, raw)
  const id = exactVerifiedIdentity(record, toMD5(cookie))
  if (!id) return
  return { accountId: String(id), ...(platform === 'tx' ? { accountKind: readQQCookie(cookie).kind === 'wechat' ? 'wechat' : 'qq' } : {}) }
}

export const clearManualPlatformCookie = async (
  platform: PlatformAccountId,
  onInstalled?: (cookie: string) => void,
  fromWebDAV = false,
  isCurrent = () => true,
): Promise<ManualCookieResult> => {
  const key = platformCookieKey(platform)
  const previous = settingState.setting[key]
  const previousSource = settingState.setting['common.tx_cookie_source']
  if (fromWebDAV && manualReplacement.isPending(platform)) return 'stale'
  manualReplacement.cancel(platform)
  await loadRecords()
  if (!isCurrent() || manualReplacement.isPending(platform) || settingState.setting[key] !== previous ||
      (platform === 'tx' && settingState.setting['common.tx_cookie_source'] !== previousSource)) return 'stale'
  const identity = rememberedIdentity(platform, previous)
  const sharedQQ = platform !== 'tx' || (previousSource !== 'native' && !readQQCookie(previous).refreshKey)
  const prior = records[platform]
  const intent = currentCookieIntent(platform)
  const patch = cookieIntentPatch(platform,
    !fromWebDAV ? { kind: 'logout', ...(sharedQQ ? identity : undefined) } : undefined)
  const origin = fromWebDAV ? 'webdav' : undefined
  updateSetting({ ...patch, [key]: '', ...(platform === 'tx' ? { 'common.tx_cookie_source': '' } : {}) }, origin)
  delete records[platform]
  emitUpdate()
  try {
    await settingActions.flushSetting(true)
  } catch {
    if (isCurrent() && !settingState.setting[key]) {
      updateSetting({ ...cookieIntentPatch(platform, intent), [key]: previous,
        ...(platform === 'tx' ? { 'common.tx_cookie_source': previousSource } : {}) }, origin)
      if (prior) records[platform] = prior
      emitUpdate()
    }
    return 'unavailable'
  }
  void saveRecords()
  onInstalled?.('')
  if (platform === 'wy' && fromWebDAV) enqueueWyCookieNativeSync('')
  return 'saved'
}

export const replaceManualPlatformCookie = (
  platform: PlatformAccountId,
  raw: string,
  onInstalled?: (cookie: string) => void
): Promise<ManualCookieResult> | undefined => {
  if (!raw.trim()) {
    manualReplacement.cancel(platform)
    return Promise.resolve('unchanged')
  }

  const cookie = normalizeCandidate(platform, raw)
  if (!cookie) {
    manualReplacement.cancel(platform)
    return Promise.resolve('invalid')
  }
  if (cookie === getCookie(platform)) {
    manualReplacement.cancel(platform)
    return
  }
  return replaceValidatedPlatformCookie(platform, cookie, { onInstalled })
}

const platformCookieKey = (platform: PlatformAccountId) => `common.${platform}_cookie` as const
const normalizeCandidate = (platform: PlatformAccountId, raw: string) => platform === 'tx'
  ? normalizeQQCookie(raw)
  : sanitizeCookie(platform === 'wy' ? normalizeWyCookie(raw) : raw)

const replaceValidatedPlatformCookie = (
  platform: PlatformAccountId,
  cookie: string,
  {
    onInstalled,
    source = '',
    isTargetCurrent = () => true,
    expectedAccountId,
    fromWebDAV = false,
    proof,
    commit = (apply) => apply(),
  }: {
    onInstalled?: (cookie: string) => void
    source?: '' | 'web'
    isTargetCurrent?: () => boolean
    expectedAccountId?: string
    fromWebDAV?: boolean
    proof?: WebDAVCookieProof
    commit?: (apply: () => void) => void
  }
): Promise<ManualCookieResult> | undefined => {
  const key = platformCookieKey(platform)
  const previous = settingState.setting[key]
  const previousSource = settingState.setting['common.tx_cookie_source']
  const handleAccountChange = (keys: Array<keyof LX.AppSetting>) => {
    if (keys.includes(key) || (platform === 'tx' && keys.includes('common.tx_cookie_source')))
      manualReplacement.cancel(platform)
  }
  const request = manualReplacement.begin(platform, cookie, {
    async verify() {
      await loadRecords()
      const profile = proof?.status === 'valid' && proof.cookie === cookie
        ? proof.profile : await fetchIsolatedAccount(platform, cookie)
      const id = profile.verifiedAccountId
      if (fromWebDAV && expectedAccountId && String(id) !== expectedAccountId) {
        if (platform === 'tx') throw new QQAuthenticationError()
        throw new Error('Cookie 无效')
      }
      return profile
    },
    isCurrent: () => isTargetCurrent() && settingState.setting[key] === previous &&
      (platform !== 'tx' || settingState.setting['common.tx_cookie_source'] === previousSource),
    isInvalid: (error) =>
      platform === 'tx' ? error instanceof QQAuthenticationError : isExpiredError(error),
    commit(profile: PlatformAccountProfile) {
      commit(() => {
        const intent = cookieIntentPatch(platform, fromWebDAV ? undefined : { kind: 'login' })
        if (platform === 'tx') writeQQCookie(cookie, source, fromWebDAV ? 'webdav' : undefined, intent)
        else {
          updateSetting({ [key]: cookie, ...intent }, fromWebDAV ? 'webdav' : undefined)
          if (fromWebDAV) settingActions.flushSetting()
        }
        onInstalled?.(settingState.setting[key])

        records[platform] = {
          cookieHash: toMD5(getCookie(platform)),
          status: 'valid',
          verifiedForWebDAV: true,
          profile,
        }
        void saveRecords()
        emitUpdate()
      })
    },
  })
  if (!request) return

  global.state_event.on('configUpdated', handleAccountChange)
  return request.finally(() => global.state_event.off('configUpdated', handleAccountChange))
}

const accountSaveLog = createLog(LOG_SOURCE.ACCOUNT, 'save')
const logCookieSave = (level: 'info' | 'warn', message: string) => {
  accountSaveLog[level](message)
  if (level === 'warn') console.warn(`[ACCOUNT][save] ${message}`)
  else console.log(`[ACCOUNT][save] ${message}`)
}

export const saveManualPlatformCookie = async (
  platform: PlatformAccountId,
  raw: string,
  onInstalled?: (cookie: string) => void
): Promise<ManualCookieResult> => {
  manualReplacement.cancel(platform)
  const cookie = normalizeCandidate(platform, raw)
  if (!cookie) {
    logCookieSave('warn', `save_status=invalid platform=${platform} reason=empty_cookie`)
    return 'invalid'
  }
  const key = platformCookieKey(platform)
  const intent = cookieIntentPatch(platform, { kind: 'login' })
  if (platform === 'tx') writeQQCookie(cookie, '', undefined, intent)
  else updateSetting({ [key]: cookie, ...intent })
  onInstalled?.(cookie)
  await loadRecords()
  const cookieHash = toMD5(getCookie(platform))
  const seq = (checkSeq.get(platform) ?? 0) + 1
  checkSeq.set(platform, seq)
  records[platform] = { cookieHash, status: 'checking', profile: null }
  emitUpdate()
  logCookieSave(
    'info',
    `save_status=checking platform=${platform} cookie_len=${cookie.length} hash=${cookieHash.slice(0, 8)}`
  )
  try {
    const profile = await fetchIsolatedAccount(platform, cookie)
    if (checkSeq.get(platform) === seq && getCookie(platform) === cookie) {
      records[platform] = { cookieHash, status: 'valid', profile }
      clearCookieUnavailable(platform, cookieHash)
      emitUpdate()
      await saveRecords()
    }
    logCookieSave(
      'info',
      `save_status=valid platform=${platform} hash=${cookieHash.slice(0, 8)} name=${profile.name || '-'} userId=${profile.userId || '-'}`
    )
    return 'saved'
  } catch (error) {
    const invalid = platform === 'tx' ? error instanceof QQAuthenticationError : isExpiredError(error)
    const reason = error instanceof Error ? error.message : String(error)
    if (checkSeq.get(platform) === seq && getCookie(platform) === cookie) {
      records[platform] = { cookieHash, status: invalid ? 'expired' : 'error', profile: null }
      if (invalid) notifyCookieUnavailable(platform, cookieHash)
      emitUpdate()
      await saveRecords()
    }
    logCookieSave(
      'warn',
      `save_status=${invalid ? 'invalid' : 'error'} platform=${platform} hash=${cookieHash.slice(0, 8)} reason=${reason}`
    )
    return invalid ? 'invalid' : 'unavailable'
  }
}

export const installValidatedWebDAVCookie = (
  platform: PlatformAccountId,
  raw: string,
  isTargetCurrent: () => boolean,
  expectedAccountId?: string,
  commit?: (apply: () => void) => void,
  proof?: WebDAVCookieProof,
): Promise<ManualCookieResult> => {
  if (!isTargetCurrent() || manualReplacement.isPending(platform)) return Promise.resolve('stale')
  const cookie = normalizeCandidate(platform, raw)
  if (!cookie) return Promise.resolve('invalid')
  if (platform === 'tx') {
    const current = settingState.setting['common.tx_cookie']
    const local = readQQCookie(current)
    const candidate = readQQCookie(cookie)
    if (current && (settingState.setting['common.tx_cookie_source'] === 'native' ||
        local.loginSource === 'native' || local.refreshKey)) return Promise.resolve('stale')
    if (candidate.identityConflict || candidate.refreshKey ||
        !candidate.musicid || !candidate.musickey) return Promise.resolve('invalid')
  }
  const previousCookie = settingState.setting[platformCookieKey(platform)]
  const previousSource = settingState.setting['common.tx_cookie_source']
  const previousRecord = records[platform]
  const previousIntent = currentCookieIntent(platform)
  const candidateIsCurrent = () => isTargetCurrent() && getCookie(platform) === cookie &&
    (platform !== 'tx' || settingState.setting['common.tx_cookie_source'] === 'web')
  const installed = replaceValidatedPlatformCookie(platform, cookie, {
    source: platform === 'tx' ? 'web' : '',
    isTargetCurrent,
    expectedAccountId,
    fromWebDAV: true,
    commit,
    proof,
  })
  return installed?.then(async result => {
    if (result !== 'saved') return result
    try {
      await settingActions.flushSetting(true)
      if (!candidateIsCurrent()) return 'stale'
      if (platform === 'wy') enqueueWyCookieNativeSync(cookie)
      return 'saved'
    } catch {
      if (!candidateIsCurrent()) return 'stale'
      if (platform === 'tx') writeQQCookie(previousCookie, previousSource, 'webdav', cookieIntentPatch(platform, previousIntent))
      else updateSetting({ [platformCookieKey(platform)]: previousCookie, ...cookieIntentPatch(platform, previousIntent) }, 'webdav')
      if (previousRecord) records[platform] = previousRecord
      else delete records[platform]
      void saveRecords()
      emitUpdate()
      return 'unavailable'
    }
  }) ?? Promise.resolve('stale')
}

export const initPlatformAccounts = async () => {
  if (startupCheckStarted) return
  startupCheckStarted = true
  registerQQAccount()
  registerCookiePersistence('wy', 'common.wy_cookie')
  registerCookiePersistence('kg', 'common.kg_cookie')
  startupCookieReady = loadRecords().then(async () => {
    if (!settingState.setting['sync.webdav.autoSync'] || !settingState.setting['sync.webdav.syncCookies'] ||
        !settingState.setting['sync.webdav.url']) return
    const { syncStartupCookies } = await import('./sync/webdavSync')
    return syncStartupCookies()
  }).catch(() => undefined)
  const result = await startupCookieReady
  const wyCookie = getCookie('wy')
  if (wyCookie && !(await startupOutcome('wy', result))?.conflict) void wyUser.refreshLoginToken(wyCookie, true, result)
  try {
    await Promise.all([
      checkPlatformAccount('wy'),
      checkQQAccount('startup'),
      checkPlatformAccount('kg'),
    ])
  } finally {
    startupCookieReady = undefined
  }
}

export const usePlatformAccount = (
  platform: PlatformAccountId,
  cookie: string,
  visible = false
) => {
  const [, setRevision] = useState(0)

  useEffect(() => {
    const update = () => setRevision((revision) => revision + 1)
    listeners.add(update)
    update()
    return () => {
      listeners.delete(update)
    }
  }, [])

  useEffect(() => {
    if (platform !== 'tx' || !visible || !cookie) return
    let active = true
    void loadRecords().then(async () => {
      if (!active || getCookie(platform) !== normalizeQQCookie(cookie)) return
      const view = getPlatformAccountView(platform, cookie)
      if (
        view.status === 'expired' ||
        view.status === 'incomplete' ||
        (view.status !== 'error' && (view.profile?.name || view.profile?.avatar))
      )
        return
      await checkPlatformAccount(platform)
    })
    return () => {
      active = false
    }
  }, [cookie, platform, visible])

  return getPlatformAccountView(platform, cookie)
}
