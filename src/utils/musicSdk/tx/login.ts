import forge from 'node-forge'
import { log } from '@/utils/log'
import { zzcSign } from './utils/crypto'
import { httpFetch } from '@/utils/request'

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
  log.info('[登录][QQ][QIMEI]开始获取', {
    androidIdLength: device.androidId.length,
    deviceModel: device.model,
  })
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
  log.info('[登录][QQ][QIMEI]原始响应结构', {
    responseCode: body?.code,
    responseMessage: body?.msg || body?.message || '',
    bodyKeys: body && typeof body === 'object' ? Object.keys(body) : [],
    dataType: typeof responseData,
    dataLength: typeof responseData === 'string' ? responseData.length : 0,
  })
  if (typeof responseData === 'string') {
    try {
      responseData = JSON.parse(responseData)
    } catch (error) {
      log.error('[登录][QQ][QIMEI]响应 data JSON 解析失败', error)
      throw new Error('QIMEI 响应格式错误')
    }
  }
  const data = (responseData as { data?: unknown } | null)?.data ?? responseData
  const result = (data as { data?: unknown } | null)?.data ?? data
  const qimeiData = result as { q16?: string; q36?: string } | null
  const q16 = qimeiData?.q16 || ''
  const q36 = qimeiData?.q36 || '6c9d3cd110abca9b16311cee10001e717614'
  log.info('[登录][QQ][QIMEI]解析后字段', {
    dataKeys: data && typeof data === 'object' ? Object.keys(data) : [],
    resultKeys: result && typeof result === 'object' ? Object.keys(result) : [],
    q16Length: q16.length,
    q36Length: q36.length,
    usedQ36Fallback: !qimeiData?.q36,
  })
  if (!q16) {
    log.error('[登录][QQ][QIMEI]响应缺少 q16')
    throw new Error('QIMEI 返回字段不完整')
  }
  if (!qimeiData?.q36) log.warn('[登录][QQ][QIMEI]q36 为空，使用兼容默认值')
  log.info('[登录][QQ][QIMEI]获取成功')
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

const qqCgi = async (
  device: QQDevice,
  qimei: QQQimei,
  module: string,
  method: string,
  param: Record<string, unknown>,
  comm: Record<string, unknown> = {}
) => {
  log.info('[登录][QQ][CGI]开始请求', {
    module,
    method,
    paramKeys: Object.keys(param),
    hasQimei: Boolean(qimei.q16 && qimei.q36),
  })
  const payload = {
    comm: { ...buildQQComm(device, qimei), ...comm },
    req_0: { module, method, param },
  }
  const sign = await zzcSign(JSON.stringify(payload))
  const { body } = await httpFetch(QQ_LOGIN_URL, {
    method: 'post',
    params: { sign, _: String(Date.now()) },
    body: payload,
  }).promise
  const result = body?.req_0?.data
  log.info('[登录][QQ][CGI]收到响应', {
    module,
    method,
    outerCode: body?.code,
    innerCode: result?.code,
    hasData: Boolean(result?.data),
    message: result?.msg || result?.message || '',
  })
  if (body?.code !== 0 || result?.code) throw new Error(result?.msg || `QQ ${method} 失败`)
  return result
}

export const sendQQPhoneCode = (device: QQDevice, qimei: QQQimei, phone: string) =>
  qqCgi(
    device,
    qimei,
    'music.login.LoginServer',
    'SendPhoneAuthCode',
    { tmeAppid: 'qqmusic', areaCode: '86', phoneNo: phone },
    { tmeLoginMethod: 3 }
  )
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
  if (!credential?.musicid || !credential?.musickey) throw new Error('QQ 登录凭证字段不完整')
  return {
    musicid: Number(credential.musicid),
    musickey: credential.musickey,
    loginType: Number(credential.loginType || 0),
  }
}
export const qqCredentialToCookie = (credential: QQCredential) =>
  `uin=${credential.musicid}; qqmusic_uin=${credential.musicid}; qm_keyst=${credential.musickey}; qqmusic_key=${credential.musickey}; login_type=${credential.loginType || 0}`
