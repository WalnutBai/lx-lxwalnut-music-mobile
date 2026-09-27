import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import settingState from '@/store/setting/state'
import wyUser from '@/utils/musicSdk/wy/user'
import { refreshQQCredential, parseQQCookieCredential } from '@/utils/musicSdk/tx/login'
import txUser from '@/utils/musicSdk/tx/user'
import kgUser from '@/utils/musicSdk/kg/user'
import { toMD5 } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { log, devLog } from '@/utils/log'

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

// CK 属敏感凭证，日志只截断打印结尾后半部分（前半省略），够用于比对"重启前后是否真的换了"。
// 注意：整串 CK 的尾部是 refresh_key（续期时服务端常沿用旧值、不变），真正会变的是中间的
// musickey 段（qm_keyst / qqmusic_key）。故这里取 musickey 段尾部打印，并附整串短哈希兜底，
// 只要 h= 前后不同即说明 CK 确实变了。
const CK_TAIL_LEN = 24
const ckTail = (ck: string): string => {
  const key = /(?:qm_keyst|qqmusic_key)=([^;]*)/.exec(ck)?.[1] ?? ''
  const tail = key.length > CK_TAIL_LEN ? `…${key.slice(-CK_TAIL_LEN)}` : key || '(none)'
  return `mk=${tail} h=${toMD5(ck).slice(0, 8)}`
}

// 启动静默双续杯：每次启动对已登录的网易/QQ 平台各强制续期一次
// （force=true 绕过网易 1h / QQ 24h 节流，满足"每次启动自动续杯"）。
// fire-and-forget 且完全静默 —— SDK 层失败只写 log，绝不 toast，不影响用户正常使用。
// 诊断说明：腾讯 CK 续期能否成功，取决于存储的 CK 是否带 refresh_key（仅手机号登录返回）；
// 若不带 refresh_key 则 skipped，重启也无法自动更换 CK（需重新登录）。
const silentStartupRefresh = () => {
  const wyCookie = getCookie('wy')
  if (wyCookie) void wyUser.refreshLoginToken(wyCookie, true)
  const txCookie = getCookie('tx')
  if (txCookie) {
    const hasRefreshKey = Boolean(parseQQCookieCredential(txCookie)?.refreshKey)
    devLog(`ACCOUNT startup_refresh platform=tx cookie_present=true refresh_key=${hasRefreshKey ? 'yes' : 'no'} ck_before=${ckTail(txCookie)}`)
    void refreshQQCredential(txCookie, true)
      .then((r) => {
        if (r.skipped) devLog(`ACCOUNT startup_refresh platform=tx result=skipped reason=${r.reason ?? 'unknown'}`)
        else if (r.success) devLog(`ACCOUNT startup_refresh platform=tx result=${r.rotated ? 'rotated' : 'refreshed_unchanged'}`)
        else log.warn(`ACCOUNT startup_refresh platform=tx result=failed reason=${r.reason ?? 'unknown'}`)
      })
      .catch((e: unknown) =>
        log.error(`ACCOUNT startup_refresh platform=tx result=exception`, e instanceof Error ? e.message : String(e))
      )
  } else {
    devLog('ACCOUNT startup_refresh platform=tx cookie_present=false reason=no_cookie')
  }
}

// 全局持久化 tx-cookie-set：续期（refreshQQCredential 轮换成功）或手机号/网页登录成功时，
// SDK 会 emit 新 CK。此前唯一监听器在设置页子组件 TxCookie.tsx，仅设置页挂载时才生效，
// 导致冷启动续期结果无人落盘、重启无法自动更换 CK。改为全局注册，任意页面下都能写回 common.tx_cookie。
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

export const initPlatformAccounts = async () => {
  if (startupCheckStarted) return
  startupCheckStarted = true
  registerTxCookiePersistence()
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
