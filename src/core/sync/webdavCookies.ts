import settingActions from '@/store/setting/action'
import settingState from '@/store/setting/state'
import { clearManualPlatformCookie, installValidatedWebDAVCookie, verifyWebDAVCookieCandidate, type WebDAVCookieProof } from '@/core/platformAccount'
import { normalizeWyCookie, sanitizeCookie } from '@/utils/cookie'
import { normalizeQQCookie, readQQCookie } from '@/utils/musicSdk/tx/qqCookie'
import { currentCookieIntent, type WebDAVCookieIdentity, type WebDAVCookieRenewal } from './webdavCookieIntent'
import { digest, type SharedRecord, type WebDAVMode } from './webdavSharedState'

export const WEBDAV_COOKIE_PLATFORMS = ['tx', 'wy', 'kg'] as const
export type WebDAVCookiePlatform = typeof WEBDAV_COOKIE_PLATFORMS[number]
export type WebDAVCookieEntry = {
  cookie: string
  source?: 'web'
  accountId?: string
  accountKind?: 'qq' | 'wechat'
  issuedAt?: number
  expiresAt?: number
}
export type CookieEntries = Partial<Record<WebDAVCookiePlatform, WebDAVCookieEntry>>
type CookieFields = Record<string, unknown>

const key = (platform: WebDAVCookiePlatform) => `common.${platform}_cookie` as const
const qqSourceKey = 'common.tx_cookie_source'
const uuid = (value: unknown) => typeof value === 'string' && /^[a-z0-9_-]{1,40}$/i.test(value)
  ? value
  : undefined

const epoch = (value: string) => {
  const date = /^\d{10}$/.test(value) ? Number(value) * 1000 : NaN
  return Number.isSafeInteger(date) && date > 0 ? date : undefined
}

const cookieParts = (cookie: string) => new Map(cookie.split(';').map((part) => {
  const delimiter = part.indexOf('=')
  return [part.slice(0, delimiter).trim(), part.slice(delimiter + 1)] as const
}))

const projectCookie = (platform: WebDAVCookiePlatform, value: unknown, source?: unknown, identity?: ReturnType<typeof readQQCookie>): WebDAVCookieEntry | undefined => {
  if (typeof value !== 'string' || !value.trim()) return
  const cookie = platform === 'tx'
    ? normalizeQQCookie(value)
    : sanitizeCookie(platform === 'wy' ? normalizeWyCookie(value) : value)
  if (!cookie || /[\u0000-\u001f\u007f]/.test(cookie)) return

  if (platform === 'tx') {
    const qq = identity ?? readQQCookie(cookie)
    const accountId = uuid(qq.musicid)
    if ((source !== undefined && source !== '' && source !== 'web') ||
        qq.identityConflict || qq.refreshKey || qq.loginSource === 'native' ||
        (source !== 'web' && qq.loginSource !== 'web') || !accountId || !qq.musickey) return
    return {
      cookie, source: 'web', accountId, accountKind: qq.kind === 'wechat' ? 'wechat' : 'qq',
      issuedAt: epoch(qq.get('psrf_musickey_createtime')),
      expiresAt: epoch(qq.get('psrf_musickey_expiresat')) ?? (() => {
        const issued = epoch(qq.get('psrf_musickey_createtime'))
        const lifetime = Number(qq.get('key_expires_in') || qq.get('keyExpiresIn'))
        return issued && Number.isSafeInteger(lifetime) && lifetime > 0 && Number.isSafeInteger(issued + lifetime * 1000)
          ? issued + lifetime * 1000 : undefined
      })(),
    }
  }

  const fields = cookieParts(cookie)
  if (platform === 'wy') {
    if (!fields.get('MUSIC_U')) return
    return { cookie }
  }

  const userId = fields.get('userid')
  const legacyId = fields.get('KugooID')
  const accountId = uuid(userId || legacyId)
  if (!accountId || !/^\d+$/.test(accountId) || !/[1-9]/.test(accountId) ||
      (userId && legacyId && userId !== legacyId) || !(fields.get('token') || fields.get('t'))) return
  return { cookie, accountId }
}

export type CookieSide =
  | { kind: 'empty' | 'invalid' | 'native' }
  | { kind: 'logout'; identity?: WebDAVCookieIdentity }
  | { kind: 'cookie'; entry: WebDAVCookieEntry; explicitLogin?: boolean; proof?: WebDAVCookieProof }

export const getLocalWebDAVCookieState = (platform: WebDAVCookiePlatform, target?: string): CookieSide => {
  const raw = settingState.setting[key(platform)]
  const source = platform === 'tx' ? settingState.setting[qqSourceKey] : undefined
  const intent = currentCookieIntent(platform, target)
  if (!raw?.trim()) return intent?.kind === 'logout'
    ? { kind: 'logout', ...(intent.accountId ? { identity: { accountId: intent.accountId, accountKind: intent.accountKind } } : {}) }
    : { kind: 'empty' }
  const identity = platform === 'tx' ? readQQCookie(raw) : undefined
  if (platform === 'tx' && (source === 'native' || identity?.refreshKey || identity?.loginSource === 'native')) return { kind: 'native' }
  const entry = projectCookie(platform, raw, source, identity)
  return entry ? { kind: 'cookie', entry, explicitLogin: intent?.kind === 'login' || (intent?.kind === 'renewal' && !!intent.explicitLogin && intent.after === digest([entry.cookie, entry.source])) } : { kind: 'invalid' }
}

export const ensureWebDAVCookiePersistence = () => settingActions.flushSetting(true)

export const getRawWebDAVCookieState = (platform: WebDAVCookiePlatform, target: string) =>
  JSON.stringify([settingState.setting[key(platform)], platform === 'tx' ? settingState.setting[qqSourceKey] : undefined,
    currentCookieIntent(platform, target)])

const isObject = (value: unknown): value is CookieFields =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export const projectWebDAVCookies = (raw: unknown): CookieEntries => {
  if (!isObject(raw)) return {}
  const result: CookieEntries = {}
  for (const platform of WEBDAV_COOKIE_PLATFORMS) {
    const entry = projectCookie(platform, raw[key(platform)], platform === 'tx' ? raw[qqSourceKey] : undefined)
    if (entry) result[platform] = entry
  }
  return result
}

export const compareWebDAVCookieAccounts = (
  local?: Partial<WebDAVCookieIdentity>, remote?: Partial<WebDAVCookieIdentity>
): 'same' | 'different' | 'unknown' => {
  if (!local?.accountId || !remote?.accountId) return 'unknown'
  return local.accountId === remote.accountId && local.accountKind === remote.accountKind ? 'same' : 'different'
}

export const projectLogout = (platform: WebDAVCookiePlatform, value: unknown): WebDAVCookieIdentity | undefined => {
  if (!isObject(value)) return
  const accountId = uuid(value.accountId)
  const accountKind = value.accountKind
  if (!accountId || (platform === 'tx' && accountKind !== 'qq' && accountKind !== 'wechat')) return
  return { accountId, ...(platform === 'tx' ? { accountKind: accountKind as 'qq' | 'wechat' } : {}) }
}

export const getRemoteWebDAVCookieState = (platform: WebDAVCookiePlatform, raw: unknown, loggedOut: unknown): CookieSide => {
  const logout = isObject(loggedOut) && projectLogout(platform, loggedOut[platform])
  if (logout) return { kind: 'logout', identity: logout }
  if (!isObject(raw) || raw[key(platform)] === undefined || raw[key(platform)] === '') return { kind: 'empty' }
  if (typeof raw[key(platform)] !== 'string') return { kind: 'invalid' }
  const identity = platform === 'tx' ? readQQCookie(String(raw[key(platform)])) : undefined
  if (platform === 'tx' && (raw[qqSourceKey] === 'native' || identity?.refreshKey)) return { kind: 'native' }
  const entry = projectCookie(platform, raw[key(platform)], platform === 'tx' ? raw[qqSourceKey] : undefined, identity)
  return entry ? { kind: 'cookie', entry } : { kind: 'invalid' }
}

export const verifyCookieSide = async (platform: WebDAVCookiePlatform, side: CookieSide, isCurrent = () => true): Promise<CookieSide> => {
  if (side.kind !== 'cookie') return side
  const proof = side.proof ?? await verifyWebDAVCookieCandidate(platform, side.entry.cookie, isCurrent)
  const accountId = proof.status === 'valid'
    ? uuid(String(proof.profile.verifiedAccountId ?? ''))
    : undefined
  return { ...side, proof, entry: { ...side.entry, accountId } }
}

export type CookieDirection = 'upload' | 'download' | 'equal' | 'hold' | 'conflict' | 'unavailable'
const valid = (side: CookieSide) => side.kind === 'cookie' && side.proof?.status === 'valid'
const invalid = (side: CookieSide) => side.kind === 'invalid' || (side.kind === 'cookie' && side.proof?.status === 'invalid')
const identity = (side: CookieSide) => side.kind === 'logout' ? side.identity : side.kind === 'cookie' ? side.entry : undefined

// This decision is shared by the ordinary round, conflict preview/resolve and the QQ renewal entrance.
export const chooseCookieDirection = (
  L: CookieSide, R: CookieSide, LHash: string, RHash: string, record: SharedRecord, mode: WebDAVMode, renewal?: WebDAVCookieRenewal,
): CookieDirection => {
  if (L.kind === 'native' || R.kind === 'native') return 'hold'
  if (LHash === RHash && L.kind !== 'invalid') return 'equal'
  if (L.kind === 'empty' && R.kind === 'logout' && record.local === '' && record.remote === RHash) return 'equal'
  if ((L.kind === 'cookie' && L.proof?.status !== 'valid' && L.proof?.status !== 'invalid') ||
      (R.kind === 'cookie' && R.proof?.status !== 'valid' && R.proof?.status !== 'invalid')) return 'unavailable'
  const sameAccount = compareWebDAVCookieAccounts(identity(L), identity(R)) === 'same'
  if (L.kind === 'logout' || R.kind === 'logout') {
    if (L.kind === 'logout' && !L.identity) {
      if (valid(R) && (record.local !== LHash || record.remote !== RHash)) return 'conflict'
      return 'hold'
    }
    if (L.kind === 'logout' && R.kind === 'logout') return sameAccount ? 'equal' : 'conflict'
    if (L.kind === 'empty' || R.kind === 'empty') return L.kind === 'logout' ? 'upload' : 'download'
    if (invalid(L) || invalid(R)) return 'hold'
    if (!sameAccount) return 'conflict'
    // A renewal changes the cookie, but cannot cancel a pending logout for the same account.
    if (L.kind === 'logout') return 'upload'
    if (R.kind === 'logout' && L.kind === 'cookie' && L.explicitLogin)
      return record.remote === RHash ? 'upload' : 'conflict'
    return 'download'
  }
  const l = valid(L), r = valid(R)
  if (l && r && !sameAccount) return 'conflict'
  if (mode === 'upload') return l ? 'upload' : 'hold'
  if (mode === 'download') return r ? 'download' : 'hold'
  if (!l && !r) return 'hold'
  if (!l || !r) return l ? 'upload' : 'download'
  if (L.kind !== 'cookie' || R.kind !== 'cookie') return 'hold'
  if ((mode === 'sync' || mode === 'inspect') && renewal?.after === LHash &&
      (RHash === renewal.before || RHash === renewal.observedRemote ||
        (renewal.observedRemote === undefined && record.remote !== undefined && RHash === record.remote))) return 'upload'
  if (L.entry.expiresAt && R.entry.expiresAt && L.entry.expiresAt !== R.entry.expiresAt)
    return L.entry.expiresAt > R.entry.expiresAt ? 'upload' : 'download'
  if (record.local && record.remote && record.remote === RHash && record.local !== LHash) return 'upload'
  return 'download'
}

const platformLabels = { tx: 'QQ 音乐', wy: '网易云音乐', kg: '酷狗音乐' } as const
export const describeWebDAVCookie = (platform: WebDAVCookiePlatform, entry?: WebDAVCookieEntry, proof?: WebDAVCookieProof) => {
  if (!entry) return platformLabels[platform] + ' · 无可同步凭证'
  const login = platform === 'tx' ? entry.accountKind === 'wechat' ? '微信登录' : 'QQ 登录' : ''
  const name = proof?.status === 'valid' && typeof proof.profile.name === 'string'
    ? proof.profile.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 30) : ''
  const account = entry.accountId ? '尾号 ' + entry.accountId.slice(-(entry.accountId.length <= 4 ? 2 : 4)) : ''
  const dates = [entry.issuedAt ? '签发 ' + new Date(entry.issuedAt).toLocaleDateString() : '',
    entry.expiresAt ? '到期 ' + new Date(entry.expiresAt).toLocaleDateString() : '']
  return [platformLabels[platform], login, name, account, ...dates].filter(Boolean).join(' · ')
}

export const buildWebDAVCookieUpload = (previous: unknown, updates: CookieEntries): CookieFields => {
  const result = isObject(previous) ? { ...previous } : {}
  for (const platform of WEBDAV_COOKIE_PLATFORMS) {
    const entry = updates[platform]
    const eligible = entry && projectCookie(platform, entry.cookie, entry.source)
    if (!eligible) continue
    result[key(platform)] = eligible.cookie
    if (platform === 'tx') result[qqSourceKey] = 'web'
  }
  return result
}

export const applyWebDAVCookieDownload = async (
  platform: WebDAVCookiePlatform,
  entry: WebDAVCookieEntry | undefined,
  isCurrent: () => boolean = () => true,
  expectedAccountId?: string,
  commit?: (apply: () => void) => void,
  proof?: WebDAVCookieProof,
) => {
  if (!isCurrent()) return 'stale'
  const candidate = entry && projectCookie(platform, entry.cookie, entry.source)
  if (!candidate) return 'invalid'
  return installValidatedWebDAVCookie(platform, candidate.cookie, isCurrent,
    expectedAccountId ?? (platform === 'kg' ? candidate.accountId : undefined), commit, proof)
}

export const applyWebDAVLogout = (platform: WebDAVCookiePlatform, isCurrent: () => boolean) =>
  clearManualPlatformCookie(platform, undefined, true, isCurrent)

export const buildWebDAVLogoutUpload = (previous: unknown, updates: Partial<Record<WebDAVCookiePlatform, CookieSide>>) => {
  const result = isObject(previous) ? { ...previous } : {}
  for (const platform of WEBDAV_COOKIE_PLATFORMS) {
    const side = updates[platform]
    if (side?.kind === 'logout' && side.identity) {
      delete result[key(platform)]
      if (platform === 'tx') delete result[qqSourceKey]
    }
  }
  return result
}
