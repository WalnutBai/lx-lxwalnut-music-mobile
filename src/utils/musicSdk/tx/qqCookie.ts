import forge from 'node-forge'

export type QQLoginKind = 'qq' | 'wechat' | 'phone'

type CookieField = { name: string; value: string }
type CookieFields = Map<string, CookieField>

export const parseQQCookie = (raw = '') => {
  const fields: CookieFields = new Map()
  for (const part of raw.replace(/^\s*cookie\s*:\s*/i, '').split(';')) {
    const separator = part.indexOf('=')
    if (separator < 1) continue
    const name = part.slice(0, separator).trim()
    const value = part.slice(separator + 1).trim()
    if (!/^[a-z0-9_.-]{1,64}$/i.test(name) || !value || value.length > 8192) continue
    if (/[\u0000-\u001f\u007f]/.test(value) || /^(?:null|undefined|false)$/i.test(value)) continue
    fields.set(name.toLowerCase(), { name, value })
  }
  return fields
}

const renderCookie = (fields: CookieFields) =>
  Array.from(fields.values(), ({ name, value }) => `${name}=${value}`).join('; ')

export const normalizeQQCookie = (raw?: string | null) => renderCookie(parseQQCookie(raw ?? ''))

export const getQQCookieValue = (cookie: string, name: string) =>
  parseQQCookie(cookie).get(name.toLowerCase())?.value ?? ''

export const mergeQQCookie = (raw: string, updates: Record<string, string | null>) => {
  const fields = parseQQCookie(raw)
  for (const [name, value] of Object.entries(updates)) {
    if (value === null) fields.delete(name.toLowerCase())
    else if (value && !value.includes(';')) fields.set(name.toLowerCase(), { name, value })
  }
  return normalizeQQCookie(renderCookie(fields))
}

export const normalizeQQAccountId = (raw: string) =>
  raw.replace(/^o(?=\d)/i, '').replace(/^0+(?=\d)/, '')

const parseLoginType = (raw: string) => {
  if (!/^\d+$/.test(raw)) return undefined
  const type = Number(raw)
  return Number.isSafeInteger(type) ? type : undefined
}

export const readQQCookie = (raw: string) => {
  const fields = parseQQCookie(raw)
  const get = (key: string) => fields.get(key.toLowerCase())?.value ?? ''
  const wxuin = get('wxuin')
  const musicUin = normalizeQQAccountId(get('qqmusic_uin'))
  const qqUin = normalizeQQAccountId(get('uin'))
  const qqid = musicUin || qqUin
  const nativeRefreshKey = get('refresh_key')
  const hasQQWebTokens = Boolean(
    get('psrf_qqopenid') && get('psrf_qqaccess_token') && get('psrf_qqrefresh_token')
  )
  const explicitType = parseLoginType(get('tmelogintype'))
  const legacyType = parseLoginType(get('login_type'))
  const key = get('qqmusic_key') || get('qm_keyst')

  // The website's login_type=1 denotes QQ, but the CGI value 1 denotes WeChat.
  const wechatKey = /^W_X/i.test(key)
  const wechat =
    wechatKey || /^(?:wx|wechat)$/i.test(get('login_type')) || (!!wxuin && !/^\d+$/.test(qqid))
  const kind: QQLoginKind = wechat
    ? 'wechat'
    : hasQQWebTokens
      ? 'qq'
      : nativeRefreshKey
        ? 'phone'
        : 'qq'
  const loginSource = wechat || hasQQWebTokens ? 'web' : nativeRefreshKey ? 'native' : 'unknown'
  const identityConflict =
    (kind !== 'wechat' && !!musicUin && !!qqUin && musicUin !== qqUin) ||
    (!wechat && hasQQWebTokens && explicitType === 1) ||
    (wechat && explicitType === 2)
  const id = kind === 'wechat' ? normalizeQQAccountId(wxuin) || qqid : qqid
  const musicid = /^[a-z0-9_-]+$/i.test(id) && !/^0+$/.test(id) ? id : ''
  const musickey = key
  const loginType =
    kind === 'wechat' ? 1 : (explicitType ?? (loginSource === 'web' ? 2 : (legacyType ?? 2)))
  return {
    kind,
    loginSource,
    identityConflict,
    loginType,
    legacyLoginType: legacyType ?? 0,
    cookieLoginType: explicitType,
    musicid,
    musickey,
    webRefresh: !identityConflict && kind === 'qq' && hasQQWebTokens && /^\d+$/.test(musicid),
    refreshKey: nativeRefreshKey,
    encryptUin: get('euin'),
    skey: get('p_skey') || get('skey'),
    get,
    toCookie: () => renderCookie(fields),
  }
}

export const fingerprintQQMusicKey = (key: string) =>
  /^[!-~]+$/.test(key) ? forge.md.sha256.create().update(key).digest().toHex().slice(0, 12) : '-'

export const parseQQCookieCredential = (cookie: string) => {
  const credential = readQQCookie(cookie)
  return credential.musicid && credential.musickey ? credential : null
}

export const QQ_CHECK_INTERVAL = 60 * 60 * 1000
const QQ_DAY = 24 * QQ_CHECK_INTERVAL
export const QQ_RENEW_AGE = 2 * QQ_DAY
export const QQ_RETRY_BACKOFF = 30 * 60 * 1000

export const qqServerEpoch = (text: string) => /^\d{10}$/.test(text) ? Number(text) * 1000 || undefined : undefined
const keyLifetime = (get: ReturnType<typeof readQQCookie>['get']) => {
  const text = get('key_expires_in') || get('keyExpiresIn')
  return /^\d+$/.test(text) ? Number(text) * 1000 : 0
}
export const qqExpiryFromLifetime = (created: number, lifetime: number) => {
  const expires = created + lifetime
  return created > 0 && lifetime > 0 && Number.isSafeInteger(expires) ? expires : undefined
}

export const qqMusicKeyIssuedAt = ({ get }: Pick<ReturnType<typeof readQQCookie>, 'get'>) =>
  qqServerEpoch(get('psrf_musickey_createtime'))

// Server credential lifetime only; unlike the renewal window, never uses the device clock.
export const qqMusicKeyExpiry = (credential: Pick<ReturnType<typeof readQQCookie>, 'get'>) => {
  const explicit = qqServerEpoch(credential.get('psrf_musickey_expiresat'))
  if (explicit) return explicit
  const issuedAt = qqMusicKeyIssuedAt(credential)
  return issuedAt ? qqExpiryFromLifetime(issuedAt, keyLifetime(credential.get)) : undefined
}

export const qqRenewalDue = (cookie: string, now: number, lastRenewedAt?: number, parsed = readQQCookie(cookie)) => {
  const { get, webRefresh } = parsed
  const issuedAt = qqMusicKeyIssuedAt(parsed) ?? 0
  const created = Math.max(issuedAt, lastRenewedAt ?? 0)
  // Local renewal timing is only an estimate when the server lifetime is unknown.
  const expires = qqMusicKeyExpiry(parsed) ?? (!issuedAt ? qqExpiryFromLifetime(created, keyLifetime(get)) : undefined) ?? 0
  if (webRefresh && expires > 0) {
    const validFor = expires - (issuedAt || created)
    // A key issued with a lifetime of one day or less must not be immediately due again.
    const lead =
      (issuedAt || created) && validFor > 0 && validFor <= QQ_DAY
        ? Math.min(QQ_CHECK_INTERVAL, validFor / 5)
        : QQ_DAY
    return now >= expires - lead
  }
  if (created && expires > 0) {
    return now >= expires - Math.min(QQ_CHECK_INTERVAL, Math.max(0, expires - created) / 5)
  }
  return !created || now - created >= (webRefresh ? QQ_RENEW_AGE : QQ_DAY)
}

export class QQAuthenticationError extends Error {
  constructor() {
    super('QQ音乐暂无法验证登录状态，请稍后重试')
  }
}
