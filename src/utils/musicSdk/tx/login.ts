import forge from 'node-forge'
import { zzcSign } from './utils/crypto'
import { httpFetch } from '@/utils/request'
import { log, devLog } from '@/utils/log'

const QIMEI_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----\nMIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDEIxgwoutfwoJxcGQeedgP7FG9qaIuS0qzfR8gWkrkTZKM2iWHn2ajQpBRZjMSoSf6+KJGvar2ORhBfpDXyVtZCKpqLQ+FLkpncClKVIrBwv6PHyUvuCb0rIarmgDnzkfQAqVufEtR64iazGDKatvJ9y6B9NMbHddGSAUmRTCrHQIDAQAB\n-----END PUBLIC KEY-----`
const QIMEI_APP_KEY = '0AND0HD6FE4HY80F'
const QIMEI_SECRET = 'ZdJqM15EeO2zWc08'
const QIMEI_PACKAGE = 'com.tencent.qqmusic'
const QIMEI_CHANNEL = '10003505'
const QQ_LOGIN_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg'

export interface QQCredential {
  musicid: number
  musickey: string
  loginType?: number
  encryptUin?: string
  // 票据续期用的刷新钥匙：手机号登录返回，必须持久化，否则 CK 过期/被轮换后无法自救
  refreshKey?: string
}
export interface QQDevice {
  androidId: string
  brand: string
  model: string
  imei: string
  fingerprint: string
  openUdid: string
  sdk: number
  release: string
}
export interface QQQimei {
  q16: string
  q36: string
}

const randomHex = (length: number) =>
  Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('')
const md5 = (value: string) => forge.md.md5.create().update(value).digest().toHex()
const aesQimei = (key: string, value: string) => {
  const cipher = forge.cipher.createCipher('AES-CBC', forge.util.createBuffer(key))
  cipher.start({ iv: key })
  cipher.update(forge.util.createBuffer(value))
  cipher.finish()
  return cipher.output.getBytes()
}

export const createQQDevice = (): QQDevice => ({
  androidId: randomHex(16),
  brand: 'Xiaomi',
  model: 'MI 6',
  imei: `86${randomHex(13)}`,
  fingerprint: 'xiaomi/iarim/sagit:10/eomam.200122.001/user/release-keys',
  openUdid: randomHex(32),
  sdk: 29,
  release: '10',
})

export const getQQQimei = async (device: QQDevice): Promise<QQQimei> => {
  const timestamp = Math.floor(Date.now() / 1000)
  const key = randomHex(16)
  const nonce = randomHex(16)
  const payload = {
    androidId: device.androidId,
    platformId: 1,
    appKey: QIMEI_APP_KEY,
    appVersion: '14.9.0.8',
    brand: device.brand,
    channelId: QIMEI_CHANNEL,
    cid: '',
    imei: device.imei,
    imsi: '',
    mac: '',
    model: device.model,
    networkType: 'unknown',
    oaid: '',
    osVersion: `Android ${device.release},level ${device.sdk}`,
    qimei: '',
    qimei36: '',
    sdkVersion: '1.2.13.6',
    targetSdkVersion: '33',
    audit: '',
    userId: '{}',
    packageId: QIMEI_PACKAGE,
    deviceType: 'Phone',
    sdkName: '',
    reserved: JSON.stringify({
      bod: device.brand,
      dv: device.model,
      manufact: device.brand,
      name: device.model,
      kernel: `Linux Android ${device.release}`,
    }),
  }
  const encryptedKey = forge.pki.publicKeyFromPem(QIMEI_PUBLIC_KEY).encrypt(key, 'RSAES-PKCS1-V1_5')
  const key64 = forge.util.encode64(encryptedKey)
  const params64 = forge.util.encode64(aesQimei(key, JSON.stringify(payload)))
  const extra = JSON.stringify({ appKey: QIMEI_APP_KEY })
  const { body } = await httpFetch('https://api.tencentmusic.com/tme/trpc/proxy', {
    method: 'post',
    headers: {
      Host: 'api.tencentmusic.com',
      method: 'GetQimei',
      service: 'trpc.tme_datasvr.qimeiproxy.QimeiProxy',
      appid: 'qimei_qq_android',
      sign: md5(`qimei_qq_androidpzAuCmaFAaFaHrdakPjLIEqKrGnSOOvH${timestamp}`),
      timestamp: String(timestamp),
      'User-Agent': 'QQMusic',
    },
    body: {
      app: 0,
      os: 1,
      qimeiParams: {
        key: key64,
        params: params64,
        time: String(timestamp),
        nonce,
        sign: md5(`${key64}${params64}${timestamp * 1000}${nonce}${QIMEI_SECRET}${extra}`),
        extra,
      },
    },
  }).promise
  let responseData: unknown = body?.data
  if (typeof responseData === 'string') {
    try {
      responseData = JSON.parse(responseData)
    } catch (error) {
      log.error('ACCOUNT qimei_parse_failed platform=tx stage=parse reason=parse_failed', error)
      throw new Error('QIMEI 响应格式错误')
    }
  }
  const data = (responseData as { data?: unknown } | null)?.data ?? responseData
  const result = (data as { data?: unknown } | null)?.data ?? data
  const qimeiData = result as { q16?: string; q36?: string } | null
  const q16 = qimeiData?.q16 || ''
  const q36 = qimeiData?.q36 || '6c9d3cd110abca9b16311cee10001e717614'
  if (!q16) {
    log.error(`ACCOUNT qimei_fetch_failed platform=tx stage=parse reason=empty_result code=${body?.code ?? 'unknown'}`)
    throw new Error('QIMEI 返回字段不完整')
  }
  if (!qimeiData?.q36) devLog('ACCOUNT qimei_fallback platform=tx reason=empty_result fallback=use_default_q36')
  return { q16, q36 }
}

export const buildQQComm = (
  device: QQDevice,
  qimei: QQQimei,
  credential: QQCredential = { musicid: 0, musickey: '' }
) => ({
  ct: 11,
  cv: 14090008,
  v: 14090008,
  chid: QIMEI_CHANNEL,
  qq: credential.musicid ? String(credential.musicid) : undefined,
  authst: credential.musickey || undefined,
  tmeAppID: 'qqmusic',
  tmeLoginType: credential.loginType,
  QIMEI: qimei.q16,
  QIMEI36: qimei.q36,
  OpenUDID: device.openUdid,
  OpenUDID2: device.openUdid,
  udid: device.openUdid,
  aid: device.androidId,
  os_ver: device.release,
  phonetype: device.model,
  devicelevel: String(device.sdk),
  newdevicelevel: String(device.sdk),
  rom: device.fingerprint,
})

/**
 * 模块级 device/qimei 缓存。
 * App 版 musicu.fcg 请求的 comm 里必须带设备指纹与 QIMEI（只带 qq/authst 不够），
 * user.ts 与 dailyRec.js 共用这一份，避免各处重复造。
 */
let _qqDevice: QQDevice | null = null
let _qqQimeiPromise: Promise<QQQimei> | null = null

export const getQQAuthContext = (): Promise<{ device: QQDevice; qimei: QQQimei }> => {
  _qqDevice = _qqDevice || createQQDevice()
  if (!_qqQimeiPromise) {
    _qqQimeiPromise = getQQQimei(_qqDevice).catch((error) => {
      _qqQimeiPromise = null
      throw error
    })
  }
  return _qqQimeiPromise.then((qimei) => ({ device: _qqDevice as QQDevice, qimei }))
}

const qqCgi = async (
  device: QQDevice,
  qimei: QQQimei,
  module: string,
  method: string,
  param: Record<string, unknown>,
  comm: Record<string, unknown> = {},
  allowError = false,
  cookie?: string
) => {
  const payload = {
    comm: { ...buildQQComm(device, qimei), ...comm },
    req_0: { module, method, param },
  }
  const sign = await zzcSign(JSON.stringify(payload))
  const { body } = await httpFetch(QQ_LOGIN_URL, {
    method: 'post',
    params: { sign, _: String(Date.now()) },
    headers: cookie ? { Cookie: cookie } : undefined,
    body: payload,
  }).promise
  const result = body?.req_0
  if (!allowError && (body?.code !== 0 || result?.code)) {
    const code = result?.code ?? body?.code
    const data = result?.data as Record<string, unknown> | undefined
    const message =
      (data?.errMsg as string) ||
      (data?.msg as string) ||
      (data?.message as string) ||
      (result?.msg as string) ||
      (result?.message as string) ||
      `QQ ${method} 失败(code=${code})`
    // 失败时把「请求 + 响应」一次性打全，用户可直接从软件内「日志」页复制反馈
    log.error(`ACCOUNT cgi_request_failed platform=tx code=${code ?? 'unknown'} reason=unknown`, message)
    throw new Error(message)
  }
  return result
}

// SendPhoneAuthCode 返回码（与 QQMusicApi-new 的 PhoneLoginEvents 一致）
// 0 = 发送成功；20276 = 需要安全验证（滑块，附 securityURL）；100001 = 操作过于频繁
export type QQPhoneCodeEvent = 'send' | 'captcha' | 'frequency'
export interface QQPhoneCodeResult {
  event: QQPhoneCodeEvent
  securityUrl: string
}

export const sendQQPhoneCode = async (
  device: QQDevice,
  qimei: QQQimei,
  phone: string
): Promise<QQPhoneCodeResult> => {
  const result = await qqCgi(
    device,
    qimei,
    'music.login.LoginServer',
    'SendPhoneAuthCode',
    { tmeAppid: 'qqmusic', areaCode: '86', phoneNo: phone },
    { tmeLoginMethod: 3 },
    true
  )
  const code = result?.code
  const data = (result?.data || {}) as {
    securityURL?: string
    errMsg?: string
    msg?: string
    message?: string
  }
  // 需要安全验证（滑块）：code=20276，或响应体带 securityURL（robot defense 场景）
  if (code === 20276 || Boolean(data.securityURL)) {
    log.warn(`ACCOUNT send_captcha_blocked platform=tx code=${code ?? 'unknown'} reason=risk_control action=captcha_verify_required`)
    return { event: 'captcha', securityUrl: data.securityURL || '' }
  }
  if (code === 100001) {
    log.warn(`ACCOUNT send_captcha_rate_limited platform=tx code=${code} reason=rate_limited action=retry_later`)
    return { event: 'frequency', securityUrl: '' }
  }
  if (code == null || code === 0) return { event: 'send', securityUrl: '' }
  const message =
    data.errMsg ||
    data.msg ||
    data.message ||
    (result?.msg as string) ||
    (result?.message as string) ||
    'QQ验证码发送失败'
  log.error(`ACCOUNT send_captcha_failed platform=tx code=${code ?? 'unknown'} reason=unknown`, message)
  throw new Error(message)
}
export const loginQQPhone = async (
  device: QQDevice,
  qimei: QQQimei,
  phone: string,
  code: string
): Promise<QQCredential> => {
  const data = await qqCgi(
    device,
    qimei,
    'music.login.LoginServer',
    'Login',
    { phoneNo: phone, code, loginMode: 1 },
    { tmeLoginMethod: 3, tmeLoginType: 0 }
  )
  const credential = data?.data || data
  if (!credential?.musicid || !credential?.musickey) {
    log.error('ACCOUNT login_failed platform=tx stage=parse_credential reason=invalid_param')
    throw new Error('QQ 登录凭证字段不完整')
  }
  return {
    musicid: Number(credential.musicid),
    musickey: credential.musickey,
    loginType: Number(credential.loginType || 0),
    // encryptUin 是收藏歌曲/收藏歌单/主页等接口必需的加密 uin（musicu.fcg 体系的 enc_host_uin/uin 参数），
    // 手机号登录的 Cookie 里没有 euin 字段，必须从这里单独提取并持久化。
    encryptUin: String(credential.encryptUin || ''),
    // refresh_key 是票据续期（Login + loginMode=2）必需的刷新钥匙，不持久化就无法自救
    refreshKey: String(credential.refresh_key || ''),
  }
}
export const qqCredentialToCookie = (credential: QQCredential) => {
  const parts = [
    `uin=${credential.musicid}`,
    `qqmusic_uin=${credential.musicid}`,
    `qm_keyst=${credential.musickey}`,
    `qqmusic_key=${credential.musickey}`,
    `login_type=${credential.loginType || 0}`,
  ]
  if (credential.encryptUin) parts.push(`euin=${credential.encryptUin}`)
  if (credential.refreshKey) parts.push(`refresh_key=${credential.refreshKey}`)
  return parts.join('; ')
}

/**
 * 从 Cookie 字符串解析 musickey 体系凭证（手机号登录 / QQ音乐 web 登录）。
 * musickey 体系：登录态由 comm 里的 qq(musicid) + authst(musickey) + tmeLoginType 承载，
 * 而非 Cookie 里的 skey。返回 null 表示该 Cookie 不是 musickey 体系（网页/扫码登录的 skey 体系）。
 */
export const parseQQCookieCredential = (cookie: string): QQCredential | null => {
  if (!cookie) return null
  const getVal = (name: string) =>
    cookie.match(new RegExp(`(?:^|;)\\s*${name}=([^;]*)`))?.[1] || ''
  const musickey = getVal('qqmusic_key') || getVal('qm_keyst')
  const musicid = getVal('qqmusic_uin') || getVal('uin')
  if (!musickey || !musicid) return null
  return {
    musicid: Number(musicid),
    musickey,
    loginType: Number(getVal('login_type') || 0),
    encryptUin: getVal('euin'),
    refreshKey: getVal('refresh_key'),
  }
}

// ================= 票据自动续期（参考 API/QQMusicApi-new login.refresh_credential） =================
// musickey 体系（loginType=2）：Login 接口 + loginMode=2 + refresh_key → 服务端签发全新 musickey（轮换式）。
// 频率保守取 24h：QQ musickey 本身长期有效，且 Login 是风控敏感接口，高频调用反而容易触发限制。
// 仅 musickey 体系可续期（需要 refresh_key）；网页 skey 体系无续期通道，跳过。

const QQ_REFRESH_INTERVAL = 24 * 60 * 60 * 1000
const QQ_RETRY_BACKOFF = 10 * 60 * 1000
let lastQQRefreshAt = 0
let qqLastAttemptAt = 0
let qqRefreshTimer: ReturnType<typeof setInterval> | null = null
let lastQQRefreshCookie = ''

export interface QQRefreshResult {
  success: boolean
  rotated?: boolean
  skipped?: boolean
  reason?: string
}

export const refreshQQCredential = async (
  cookie: string,
  force = false
): Promise<QQRefreshResult> => {
  if (!cookie) {
    devLog('ACCOUNT cookie_refresh_skipped platform=tx reason=no_cookie')
    return { success: false, reason: 'no cookie' }
  }
  const credential = parseQQCookieCredential(cookie)
  if (!credential) {
    devLog('ACCOUNT cookie_refresh_skipped platform=tx reason=not_musickey_credential')
    return { success: false, skipped: true, reason: 'not musickey credential' }
  }
  if (!credential.refreshKey) {
    devLog('ACCOUNT cookie_refresh_skipped platform=tx reason=no_refresh_key (need phone login to gain renewal ability)')
    return {
      success: false,
      skipped: true,
      reason: 'no refresh_key (need re-login to gain renewal ability)',
    }
  }
  if (!force && Date.now() - lastQQRefreshAt < QQ_REFRESH_INTERVAL) {
    return { success: true, skipped: true }
  }
  if (!force && Date.now() - qqLastAttemptAt < QQ_RETRY_BACKOFF) {
    return { success: false, skipped: true, reason: 'backoff (recent attempt failed)' }
  }
  qqLastAttemptAt = Date.now()
  try {
    const { device, qimei } = await getQQAuthContext()
    const result = await qqCgi(
      device,
      qimei,
      'music.login.LoginServer',
      'Login',
      {
        openid: '',
        access_token: '',
        refresh_token: '',
        expired_in: 0,
        musicid: credential.musicid,
        musickey: credential.musickey,
        refresh_key: credential.refreshKey,
        loginMode: 2,
      },
      {
        tmeLoginType: credential.loginType || 2,
        qq: String(credential.musicid),
        authst: credential.musickey,
      },
      true,
      cookie
    )
    const code = result?.code
    const data = (result?.data || {}) as Record<string, unknown>
    if (code !== 0 || !data.musickey) {
      const reason = String(data.message || result?.message || `接口返回 code=${code ?? 'unknown'}`)
      log.error(`ACCOUNT cookie_refresh_failed platform=tx stage=refresh reason=unknown code=${code ?? 'unknown'}`, reason)
      return { success: false, reason }
    }

    lastQQRefreshAt = Date.now()
    if (!qqRefreshTimer) {
      qqRefreshTimer = setInterval(() => {
        if (lastQQRefreshCookie) void refreshQQCredential(lastQQRefreshCookie)
      }, QQ_REFRESH_INTERVAL)
    }
    const newCredential: QQCredential = {
      musicid: Number(data.musicid || credential.musicid),
      musickey: String(data.musickey),
      loginType: Number(data.loginType || credential.loginType || 2),
      encryptUin: String(data.encryptUin || credential.encryptUin || ''),
      refreshKey: String(data.refresh_key || credential.refreshKey || ''),
    }
    const newCookie = qqCredentialToCookie(newCredential)
    const rotated = newCookie !== cookie
    if (rotated) {
      lastQQRefreshCookie = newCookie
      global.app_event.emit('tx-cookie-set', newCookie)
    }
    return { success: true, rotated }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error ?? 'unknown error')
    log.error('ACCOUNT cookie_refresh_failed platform=tx stage=refresh reason=unknown', reason)
    return { success: false, reason }
  }
}
