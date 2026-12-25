import forge from 'node-forge'
import { zzcSign } from './utils/crypto'
import { httpFetch } from '@/utils/request'
import { log, devLog, txLog } from '@/utils/log'
import {
  fingerprintQQMusicKey,
  mergeQQCookie,
  normalizeQQAccountId,
  parseQQCookieCredential,
  qqServerEpoch,
  qqExpiryFromLifetime,
} from './qqCookie'
import { postQQAuth } from './qqAuthRequest'
import type { QQRenewal } from './qqSession'
export { parseQQCookieCredential } from './qqCookie'

const QIMEI_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----\nMIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDEIxgwoutfwoJxcGQeedgP7FG9qaIuS0qzfR8gWkrkTZKM2iWHn2ajQpBRZjMSoSf6+KJGvar2ORhBfpDXyVtZCKpqLQ+FLkpncClKVIrBwv6PHyUvuCb0rIarmgDnzkfQAqVufEtR64iazGDKatvJ9y6B9NMbHddGSAUmRTCrHQIDAQAB\n-----END PUBLIC KEY-----`
const QIMEI_APP_KEY = '0AND0HD6FE4HY80F'
const QIMEI_SECRET = 'ZdJqM15EeO2zWc08'
const QIMEI_PACKAGE = 'com.tencent.qqmusic'
const QIMEI_CHANNEL = '10003505'

interface QQCredential {
  musicid: string
  musickey: string
  loginType?: number
  legacyLoginType?: number
  encryptUin?: string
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
    sensitive: true,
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
      log.error('ACCOUNT qimei_parse_failed platform=tx stage=parse reason=parse_failed')
      throw new Error('QIMEI 响应格式错误')
    }
  }
  const data = (responseData as { data?: unknown } | null)?.data ?? responseData
  const result = (data as { data?: unknown } | null)?.data ?? data
  const qimeiData = result as { q16?: string; q36?: string } | null
  const q16 = qimeiData?.q16 || ''
  const q36 = qimeiData?.q36 || '6c9d3cd110abca9b16311cee10001e717614'
  if (!q16) {
    log.error(
      `ACCOUNT qimei_fetch_failed platform=tx stage=parse reason=empty_result code=${body?.code ?? 'unknown'}`
    )
    throw new Error('QIMEI 返回字段不完整')
  }
  if (!qimeiData?.q36)
    devLog('ACCOUNT qimei_fallback platform=tx reason=empty_result fallback=use_default_q36')
  return { q16, q36 }
}

export const buildQQComm = (
  device: QQDevice,
  qimei: QQQimei,
  credential: QQCredential = { musicid: '', musickey: '' }
) => ({
  ct: 11,
  cv: 14090008,
  v: 14090008,
  chid: QIMEI_CHANNEL,
  qq: credential.musicid ? String(credential.musicid) : undefined,
  authst: credential.musickey || undefined,
  tmeAppID: 'qqmusic',
  tmeLoginType: credential.legacyLoginType ?? credential.loginType,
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
  cookie?: string,
  numericMusicId?: string
) => {
  const payload = {
    comm: { ...buildQQComm(device, qimei), ...comm },
    req_0: { module, method, param },
  }
  const serialized = JSON.stringify(payload)
  const requestBody = numericMusicId
    ? serialized.replace('"musicid":0', `"musicid":${numericMusicId}`)
    : serialized
  const sign = await zzcSign(requestBody)
  const query = `?sign=${encodeURIComponent(sign)}&_=${Date.now()}`
  const { body, statusCode } = await postQQAuth(cookie ?? '', requestBody, query)
  if (statusCode !== 200) throw new Error('QQ音乐认证请求失败')
  const result = body?.req_0
  if (numericMusicId && body?.code !== 0) return { code: body?.code }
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
    log.error(
      `ACCOUNT cgi_request_failed platform=tx reason=unknown code=${typeof code === 'number' ? code : 'unknown'}`
    )
    throw new Error(message)
  }
  return result
}

type QQPhoneCodeEvent = 'send' | 'captcha' | 'frequency'
interface QQPhoneCodeResult {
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
  if (code === 20276 || Boolean(data.securityURL)) {
    log.warn(
      `ACCOUNT send_captcha_blocked platform=tx code=${code ?? 'unknown'} reason=risk_control action=captcha_verify_required`
    )
    return { event: 'captcha', securityUrl: data.securityURL || '' }
  }
  if (code === 100001) {
    log.warn(
      `ACCOUNT send_captcha_rate_limited platform=tx code=${code} reason=rate_limited action=retry_later`
    )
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
  log.error(
    `ACCOUNT send_captcha_failed platform=tx reason=unknown code=${typeof code === 'number' ? code : 'unknown'}`
  )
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
    musicid: String(credential.musicid),
    musickey: credential.musickey,
    loginType: Number(credential.loginType || 0),
    encryptUin: String(credential.encryptUin || ''),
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

// The native service keeps its existing loginMode:2 contract. Neither transport owns scheduling
// or persistence; the session manager verifies that the result still belongs to this account.
export const requestQQCredentialRenewal = async (cookie: string): Promise<QQRenewal> => {
  const credential = parseQQCookieCredential(cookie)
  if (!credential || credential.identityConflict) return { result: 'unknown' }
  const {
    musicid,
    musickey,
    refreshKey,
    encryptUin,
    loginType,
    legacyLoginType,
    kind,
    webRefresh,
    get,
  } = credential
  if (!webRefresh && (kind !== 'phone' || !refreshKey)) return { result: 'unknown' }
  if (!/^\d+$/.test(musicid)) return { result: 'unknown' }
  const decimalId = musicid.replace(/^0+(?=\d)/, '')
  const start = Date.now()
  let envelope
  if (webRefresh) {
    const payload = {
      comm: { uin: 0, format: 'json', ct: 24, cv: 0, authst: musickey, tmeLoginType: loginType },
      req_0: {
        module: 'QQConnectLogin.LoginServer',
        method: 'QQLogin',
        param: {
          onlyNeedAccessToken: 0,
          forceRefreshToken: 0,
          psrf_qqopenid: get('psrf_qqopenid'),
          refresh_token: get('psrf_qqrefresh_token'),
          access_token: get('psrf_qqaccess_token'),
          expired_at: Number(get('psrf_access_token_expiresat')) || 0,
          musicid: 0,
          musickey,
          musickeyCreateTime: Number(get('psrf_musickey_createtime')) || 0,
          unionid: get('psrf_qqunionid'),
          str_musicid: musicid,
          encryptUin,
        },
      },
    }
    // QQ expects numeric IDs on the wire, but a Number conversion can round long IDs.
    const requestBody = JSON.stringify(payload).replace(
      /"(uin|musicid)":0/g,
      (_, field) => `"${field}":${decimalId}`
    )
    const { statusCode, body } = await postQQAuth(cookie, requestBody)
    if (statusCode === 200 && body?.code === 0) envelope = body.req_0
    else if (statusCode === 200 && typeof body?.code === 'number') envelope = { code: body.code }
  } else {
    const { device, qimei } = await getQQAuthContext()
    envelope = await qqCgi(
      device,
      qimei,
      'music.login.LoginServer',
      'Login',
      {
        openid: '',
        access_token: '',
        refresh_token: '',
        expired_in: 0,
        musicid: 0,
        musickey,
        refresh_key: refreshKey,
        loginMode: 2,
      },
      { tmeLoginType: legacyLoginType || 2, qq: musicid, authst: musickey },
      true,
      cookie,
      decimalId
    )
  }

  const code = typeof envelope?.code === 'number' ? envelope.code : undefined
  const data = envelope?.data
  const nextKey: string = typeof data?.musickey === 'string' ? data.musickey.trim() : ''
  txLog?.info?.(
    'qq_refresh_reply',
    `status=${code === 0 && nextKey ? 'key_received' : code != null && code !== 0 ? 'rejected' : 'unknown'} login=${kind} code=${code ?? '-'} old_key=${fingerprintQQMusicKey(musickey)} received_key=${fingerprintQQMusicKey(nextKey)} elapsed_ms=${Date.now() - start}`
  )
  if (
    code !== 0 ||
    !nextKey ||
    /[;\u0000-\u001f\u007f]/.test(nextKey) ||
    /^(?:0|null|undefined|false)$/i.test(nextKey)
  ) {
    const rejected = webRefresh ? typeof code === 'number' && code !== 0 : code === 1000
    return { result: rejected ? 'rejected' : 'unknown' }
  }
  const returnedId = data.str_musicid ?? data.musicid
  if (
    returnedId != null &&
    ((typeof returnedId !== 'string' && !Number.isSafeInteger(returnedId)) ||
      normalizeQQAccountId(String(returnedId).trim()) !== decimalId)
  )
    return { result: 'unknown' }
  if (
    webRefresh &&
    typeof data.openid === 'string' &&
    data.openid &&
    data.openid !== get('psrf_qqopenid')
  )
    return { result: 'unknown' }

  const validFor = Number(data.keyExpiresIn ?? data.key_expires_in)
  // A web cookie is shared across devices: never synthesize a service timestamp from this device.
  const createdAt = webRefresh
    ? (qqServerEpoch(String(data.musickeyCreateTime ?? '')) ?? 0) / 1000
    : Number(data.musickeyCreateTime) || Math.floor(Date.now() / 1000)
  const webLifetime = Number.isInteger(validFor) && Number.isSafeInteger(validFor * 1000) && validFor > 0 ? validFor : 0
  const serviceExpiry = webRefresh ? qqExpiryFromLifetime(createdAt * 1000, webLifetime * 1000) : undefined
  const webExpiresAt = serviceExpiry && qqServerEpoch(String(serviceExpiry / 1000)) ? String(serviceExpiry / 1000) : null
  const nonEmpty = (value: unknown) => (typeof value === 'string' ? value : '')
  const updated = mergeQQCookie(cookie, {
    qqmusic_key: nextKey,
    qm_keyst: nextKey,
    euin: nonEmpty(data.encryptUin),
    psrf_musickey_createtime: !webRefresh || createdAt > 0 ? String(createdAt) : null,
    psrf_musickey_expiresAt: webRefresh
      ? webExpiresAt
      : validFor > 0 ? String(createdAt + validFor) : null,
    key_expires_in: webRefresh && !webExpiresAt && webLifetime ? String(webLifetime) : null,
    keyExpiresIn: null,
    ...(webRefresh
      ? {
          psrf_qqrefresh_token: nonEmpty(data.refresh_token),
          psrf_qqaccess_token: nonEmpty(data.access_token),
          psrf_access_token_expiresAt: Number(data.expired_at) > 0 ? String(data.expired_at) : '',
          psrf_qqopenid: nonEmpty(data.openid),
          psrf_qqunionid: nonEmpty(data.unionid),
        }
      : {
          refresh_key: nonEmpty(data.refresh_key),
          login_type: String(Number(data.loginType || legacyLoginType || 2) || 0),
        }),
  })
  return { result: 'ok', cookie: updated }
}
