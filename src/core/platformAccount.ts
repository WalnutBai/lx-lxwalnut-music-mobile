import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import settingState from '@/store/setting/state'
import { sanitizeCookie, sanitizeCookieWithLog } from '@/utils/cookie'
import wyUser from '@/utils/musicSdk/wy/user'
import { refreshQQCredential, parseQQCookieCredential } from '@/utils/musicSdk/tx/login'
import txUser from '@/utils/musicSdk/tx/user'
import kgUser from '@/utils/musicSdk/kg/user'
import { toMD5 } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { log, devLog } from '@/utils/log'

type PlatformAccountId = 'wy' | 'tx' | 'kg'
export type PlatformCookieStatus =
  | 'loggedOut'
  | 'unchecked'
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
  // Sanitize before use: a 36KB dirty cookie would blow past the request-header limit.
  return sanitizeCookieWithLog(settingState.setting[key], `account/${platform}`) || ''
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

const fetchAccount = async (platform: PlatformAccountId, cookie: string) => {
  switch (platform) {
    case 'wy':
      return wyUser.getUserInfo(cookie) as Promise<PlatformAccountProfile>
    case 'tx': {
      const profile = await txUser.getUserInfo()
      return {
        name: profile.name,
        avatar: profile.avatar,
        userId: profile.userId || profile.uin,
      } as PlatformAccountProfile
    }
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
  const normalized = sanitizeCookie(cookie)
  if (!normalized) return { status: 'loggedOut', profile: null }
  const record = records[platform]
  if (!record || record.cookieHash !== toMD5(normalized)) {
    return { status: 'unchecked', profile: record?.profile ?? null }
  }
  return { status: record.status, profile: record.profile }
}

export const checkPlatformAccount = async (platform: PlatformAccountId) => {
  await loadRecords()
  const cookie = getCookie(platform)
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
    if (checkSeq.get(platform) !== seq) {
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
    if (checkSeq.get(platform) !== seq) {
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

const refreshPlatformAccounts = async () => {
  await Promise.all([
    checkPlatformAccount('wy'),
    checkPlatformAccount('tx'),
    checkPlatformAccount('kg'),
  ])
}

const CK_TAIL_LEN = 24
const ckTail = (ck: string): string => {
  const key = /(?:qm_keyst|qqmusic_key)=([^;]*)/.exec(ck)?.[1] ?? ''
  const tail = key.length > CK_TAIL_LEN ? `…${key.slice(-CK_TAIL_LEN)}` : key || '(none)'
  return `mk=${tail} h=${toMD5(ck).slice(0, 8)}`
}

const silentStartupRefresh = () => {
  const wyCookie = getCookie('wy')
  if (wyCookie) void wyUser.refreshLoginToken(wyCookie, true)
  const txCookie = getCookie('tx')
  if (txCookie) {
    const hasRefreshKey = Boolean(parseQQCookieCredential(txCookie)?.refreshKey)
    devLog(
      `ACCOUNT startup_refresh platform=tx cookie_present=true refresh_key=${hasRefreshKey ? 'yes' : 'no'} ck_before=${ckTail(txCookie)}`
    )
    void refreshQQCredential(txCookie, true)
      .then((r) => {
        if (r.skipped)
          devLog(
            `ACCOUNT startup_refresh platform=tx result=skipped reason=${r.reason ?? 'unknown'}`
          )
        else if (r.success)
          devLog(
            `ACCOUNT startup_refresh platform=tx result=${r.rotated ? 'rotated' : 'refreshed_unchanged'}`
          )
        else
          log.warn(
            `ACCOUNT startup_refresh platform=tx result=failed reason=${r.reason ?? 'unknown'}`
          )
      })
      .catch((e: unknown) =>
        log.error(
          `ACCOUNT startup_refresh platform=tx result=exception`,
          e instanceof Error ? e.message : String(e)
        )
      )
  } else {
    devLog('ACCOUNT startup_refresh platform=tx cookie_present=false reason=no_cookie')
  }
}

let txCookiePersistRegistered = false
const registerTxCookiePersistence = () => {
  if (txCookiePersistRegistered) return
  txCookiePersistRegistered = true
  type CookieEvent = { on: (event: string, handler: (cookie: string) => void) => void }
  ;(global.app_event as unknown as CookieEvent).on('tx-cookie-set', (cookie: string) => {
    const ckBefore = getCookie('tx')
    updateSetting({ 'common.tx_cookie': cookie })
    if (cookie) {
      devLog(
        `ACCOUNT cookie_persist platform=tx action=set cookie_len=${cookie.length} ck_before=${ckTail(ckBefore)} ck_after=${ckTail(cookie)} rotated=${ckBefore !== cookie}`
      )
      void checkPlatformAccount('tx')
    } else {
      devLog('ACCOUNT cookie_persist platform=tx action=clear')
    }
  })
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
    updateSetting({ [settingKey]: cookie } as Partial<LX.AppSetting>)
    if (cookie) void checkPlatformAccount(platform)
  })
}

export const initPlatformAccounts = async () => {
  if (startupCheckStarted) return
  startupCheckStarted = true
  registerTxCookiePersistence()
  registerCookiePersistence('wy', 'common.wy_cookie')
  registerCookiePersistence('kg', 'common.kg_cookie')
  await loadRecords()
  silentStartupRefresh()
  await refreshPlatformAccounts()
}

export const usePlatformAccount = (platform: PlatformAccountId, cookie: string) => {
  const [view, setView] = useState(() => getPlatformAccountView(platform, cookie))

  useEffect(() => {
    const update = () => setView(getPlatformAccountView(platform, cookie))
    listeners.add(update)
    update()
    return () => {
      listeners.delete(update)
    }
  }, [cookie, platform])

  return view
}
