import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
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
import { createQQSession, type QQCheckTrigger } from '@/utils/musicSdk/tx/qqSession'
import { bindQQSession } from '@/utils/musicSdk/tx/qqSessionAccess'
import settingActions from '@/store/setting/action'
import txUser from '@/utils/musicSdk/tx/user'
import kgUser from '@/utils/musicSdk/kg/user'
import { toMD5 } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { txLog } from '@/utils/log'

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
}

interface PlatformAccountRecord {
  cookieHash: string
  status: Exclude<PlatformCookieStatus, 'loggedOut' | 'unchecked'>
  profile: PlatformAccountProfile | null
}

export interface PlatformAccountView {
  status: PlatformCookieStatus
  profile: PlatformAccountProfile | null
}

const STORAGE_KEY = 'platform_account_profiles_v1'
const records: Partial<Record<PlatformAccountId, PlatformAccountRecord>> = {}
const listeners = new Set<() => void>()
let loadPromise: Promise<void> | null = null
let startupCheckStarted = false
const checkSeq = new Map<PlatformAccountId, number>()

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
    records[platform] = {
      cookieHash,
      status: 'valid',
      profile: {
        name: profile.name || (sameAccount ? previous?.profile?.name : '') || '',
        avatar: profile.avatar || (sameAccount ? previous?.profile?.avatar : '') || '',
        userId: profile.userId || (sameAccount ? previous?.profile?.userId : undefined),
      },
    }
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
    records[platform] = {
      cookieHash,
      status,
      profile: previous?.profile ?? null,
    }
  }
  await saveRecords()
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
  source = settingState.setting['common.tx_cookie_source']
) => {
  writingQQCookie = true
  try {
    updateSetting({
      'common.tx_cookie': normalizeQQCookie(cookie),
      'common.tx_cookie_source': cookie ? source : '',
    })
    settingActions.flushSetting()
  } finally {
    writingQQCookie = false
  }
}

const qqAccount = createQQSession<PlatformAccountProfile>({
  getCookie: () => settingState.setting['common.tx_cookie'],
  getLoginSource: () => settingState.setting['common.tx_cookie_source'] || undefined,
  writeCookie: writeQQCookie,
  async verify(cookie, mode) {
    const profile = await txUser.getUserInfo(cookie, mode)
    return { name: profile.name, avatar: profile.avatar, userId: profile.uin }
  },
  renew: requestQQCredentialRenewal,
  onCheckResult(trigger, snapshot, active, result) {
    if (result.skipped && result.reason !== 'unknown') return
    const sameAccount = active.accountVersion === snapshot.accountVersion
    const status = sameAccount ? getPlatformAccountView('tx', active.cookie).status : 'stale'
    txLog?.info?.(
      'qq_check_result',
      `trigger=${trigger} status=${status} result=${result.success ? 'renewed' : (result.reason ?? 'checked')} old_key=${fingerprintQQMusicKey(readQQCookie(snapshot.cookie).musickey)} active_key=${sameAccount ? fingerprintQQMusicKey(readQQCookie(active.cookie).musickey) : '-'}`
    )
  },
  setStatus(snapshot, status, profile, previousCookie) {
    if (status === 'loggedOut') delete records.tx
    else {
      const hash = toMD5(snapshot.cookie)
      const record = records.tx
      const existing =
        record?.cookieHash === (previousCookie ? toMD5(previousCookie) : hash) ? record : undefined
      if (status === 'checking' && existing?.status === 'valid') return
      records.tx = {
        cookieHash: hash,
        status: previousCookie && existing?.status === 'valid' ? 'valid' : status,
        profile: profile ?? existing?.profile ?? null,
      }
    }
    if (status !== 'checking') void saveRecords()
    emitUpdate()
  },
})

const checkQQAccount = async (trigger: QQCheckTrigger) => {
  await loadRecords()
  return qqAccount.run(trigger)
}

export const renewCurrentQQAccount = () => checkQQAccount('manual')

const registerQQAccount = () => {
  bindQQSession(qqAccount)
  let version = qqAccount.observe().version
  global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>) => {
    if (!keys.includes('common.tx_cookie') && !keys.includes('common.tx_cookie_source')) return
    const next = qqAccount.observe()
    if (next.version === version) return
    version = next.version
    if (writingQQCookie) return
    delete records.tx
    emitUpdate()
    void checkQQAccount('cookie')
  })
  global.app_event.on('tx-cookie-set', (cookie: string, source?: 'web' | 'native') => {
    cancelManualCookieReplacement('tx')
    writeQQCookie(cookie, source ?? '')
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
  type CookieEvent = { on: (event: string, handler: (cookie: string) => void) => void }
  ;(global.app_event as unknown as CookieEvent).on(`${platform}-cookie-set`, (cookie: string) => {
    if (platform === 'wy' && !cookie) cancelManualCookieReplacement('wy')
    updateSetting({ [settingKey]: cookie } as Partial<LX.AppSetting>)
    if (cookie) void checkPlatformAccount(platform)
  })
}

type ManualCookiePlatform = 'wy' | 'tx'
const manualReplacement = createManualCookieReplacement<ManualCookiePlatform>()
export const cancelManualCookieReplacement = manualReplacement.cancel

export const replaceManualPlatformCookie = (
  platform: ManualCookiePlatform,
  raw: string,
  onInstalled?: (cookie: string) => void
): Promise<ManualCookieResult> | undefined => {
  const key = platform === 'tx' ? 'common.tx_cookie' : 'common.wy_cookie'
  const previous = settingState.setting[key]
  if (!raw.trim()) {
    manualReplacement.cancel(platform)
    if (!previous) return
    updateSetting({ [key]: '' })
    onInstalled?.('')
    if (platform === 'wy') void checkPlatformAccount('wy')
    return Promise.resolve('saved')
  }

  const cookie = platform === 'tx' ? normalizeQQCookie(raw) : sanitizeCookie(normalizeWyCookie(raw))
  if (!cookie) {
    manualReplacement.cancel(platform)
    return Promise.resolve('invalid')
  }
  if (cookie === getCookie(platform)) {
    manualReplacement.cancel(platform)
    return
  }

  const handleAccountChange = (keys: Array<keyof LX.AppSetting>) => {
    if (keys.includes(key) || (platform === 'tx' && keys.includes('common.tx_cookie_source')))
      manualReplacement.cancel(platform)
  }
  const request = manualReplacement.begin(platform, cookie, {
    async verify() {
      await loadRecords()
      if (platform === 'wy') {
        return (await wyUser.getUserInfo(cookie, true)) as PlatformAccountProfile
      }
      const profile = await txUser.getUserInfo(cookie, 'manual')
      return { name: profile.name, avatar: profile.avatar, userId: profile.uin }
    },
    isCurrent: () => settingState.setting[key] === previous,
    isInvalid: (error) =>
      platform === 'tx' ? error instanceof QQAuthenticationError : isExpiredError(error),
    commit(profile: PlatformAccountProfile) {
      if (platform === 'tx') writeQQCookie(cookie, '')
      else updateSetting({ 'common.wy_cookie': cookie })
      onInstalled?.(settingState.setting[key])

      records[platform] = {
        cookieHash: toMD5(getCookie(platform)),
        status: 'valid',
        profile,
      }
      void saveRecords()
      emitUpdate()
    },
  })
  if (!request) return

  global.state_event.on('configUpdated', handleAccountChange)
  return request.finally(() => global.state_event.off('configUpdated', handleAccountChange))
}

export const initPlatformAccounts = async () => {
  if (startupCheckStarted) return
  startupCheckStarted = true
  registerQQAccount()
  registerCookiePersistence('wy', 'common.wy_cookie')
  registerCookiePersistence('kg', 'common.kg_cookie')
  await loadRecords()
  const wyCookie = getCookie('wy')
  if (wyCookie) void wyUser.refreshLoginToken(wyCookie, true)
  await Promise.all([
    checkPlatformAccount('wy'),
    checkQQAccount('startup'),
    checkPlatformAccount('kg'),
  ])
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
