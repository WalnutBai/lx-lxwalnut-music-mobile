import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import settingState from '@/store/setting/state'
import wyUser from '@/utils/musicSdk/wy/user'
import { refreshQQCredential } from '@/utils/musicSdk/tx/login'
import txUser from '@/utils/musicSdk/tx/user'
import kgUser from '@/utils/musicSdk/kg/user'
import { toMD5 } from '@/utils/tools'

export type PlatformAccountId = 'wy' | 'tx' | 'kg'
export type PlatformCookieStatus =
  'loggedOut' | 'unchecked' | 'checking' | 'valid' | 'expired' | 'error'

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

const emitUpdate = () => {
  for (const listener of listeners) listener()
}

const getCookie = (platform: PlatformAccountId) => {
  const key = `common.${platform}_cookie` as
    | 'common.wy_cookie'
    | 'common.tx_cookie'
    | 'common.kg_cookie'
  return settingState.setting[key] || ''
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

export const getPlatformAccountView = (
  platform: PlatformAccountId,
  cookie = getCookie(platform)
): PlatformAccountView => {
  if (!cookie) return { status: 'loggedOut', profile: null }
  const record = records[platform]
  if (!record || record.cookieHash !== toMD5(cookie)) {
    return { status: 'unchecked', profile: record?.profile ?? null }
  }
  return { status: record.status, profile: record.profile }
}

export const checkPlatformAccount = async (platform: PlatformAccountId) => {
  await loadRecords()
  const cookie = getCookie(platform)
  if (!cookie) {
    delete records[platform]
    await saveRecords()
    emitUpdate()
    return
  }

  const cookieHash = toMD5(cookie)
  const previous = records[platform]
  records[platform] = {
    cookieHash,
    status: 'checking',
    profile: previous?.profile ?? null,
  }
  emitUpdate()

  try {
    const profile = await fetchAccount(platform, cookie)
    const sameAccount = Boolean(
      previous?.profile?.userId && profile.userId && previous.profile.userId === profile.userId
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
    records[platform] = {
      cookieHash,
      status: isExpiredError(error) ? 'expired' : 'error',
      profile: previous?.profile ?? null,
    }
  }
  await saveRecords()
  emitUpdate()
}

export const refreshPlatformAccounts = async () => {
  await Promise.all([
    checkPlatformAccount('wy'),
    checkPlatformAccount('tx'),
    checkPlatformAccount('kg'),
  ])
}

// 启动静默双续杯：每次启动对已登录的网易/QQ 平台各强制续期一次
// （force=true 绕过网易 1h / QQ 24h 节流，满足"每次启动自动续杯"）。
// fire-and-forget 且完全静默 —— SDK 层失败只写 log.error，绝不 toast，不影响用户正常使用。
const silentStartupRefresh = () => {
  const wyCookie = getCookie('wy')
  if (wyCookie) void wyUser.refreshLoginToken(wyCookie, true)
  const txCookie = getCookie('tx')
  if (txCookie) void refreshQQCredential(txCookie, true)
}

export const initPlatformAccounts = async () => {
  if (startupCheckStarted) return
  startupCheckStarted = true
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
