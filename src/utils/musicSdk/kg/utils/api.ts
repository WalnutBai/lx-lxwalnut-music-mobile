import axios from 'axios'
import { stringMd5 } from 'react-native-quick-md5'
import { Buffer } from '@craftzdog/react-native-buffer'
import {
  generateSidEdt,
  cryptoAesEncrypt,
  cryptoRSAEncrypt,
  cryptoAesDecrypt,
  rsaEncrypt2,
  playlistAesEncrypt,
  playlistAesDecrypt,
} from './crypto'
import { formatPlayTime } from '@/utils/common'
import { fetchIsolatedProfile } from '@/utils/request'
import { markCookieExpired } from '@/utils/hooks/useCookieGuard'
import { extractAccountInfo, normalizeAccountAvatar } from '@/utils/accountInfo'
import { generateDeviceId, generateMid } from './shared'

const KG_CONFIG = {
  appid: '1005',
  clientver: '20489',
  liteAppid: '3116',
  liteClientver: '11440',
}

const KG_API_BASE = 'https://gateway.kugou.com'
const KG_LOGIN_BASE = 'http://login.user.kugou.com'

let cachedDevice: { headers: Record<string, string>; defaultParams: Record<string, any> } | null =
  null

const ANDROID_SIGN_SALT = 'OIlwieks28dk2k092lksi2UIkp'

const KG_LOGIN_AES_KEY = '90b8382a1bb4ccdcf063102053fd75b8'
const KG_LOGIN_AES_IV = 'f063102053fd75b8'

type LogCallback = (message: string) => void
const emitErrorLog = (msg: string, onLog?: LogCallback) => {
  if (!/(失败|异常|错误|过期|无效|无法|缺少|未登录|未设置|未找到|不支持)/.test(msg)) return
  if (global.lx.isEnableLog) console.error(`[KuGou] ${msg}`)
  onLog?.(msg)
}

function md5(str: string): string {
  return stringMd5(str)
}

export function signAndroidParams(
  params: Record<string, any>,
  data?: string,
  onLog?: LogCallback
): string {
  const sortedKeys = Object.keys(params).sort()
  const paramsString = sortedKeys
    .map((key) => {
      const value = typeof params[key] === 'object' ? JSON.stringify(params[key]) : params[key]
      return `${key}=${value}`
    })
    .join('')

  const dataStr = data || ''
  const signStr = `${ANDROID_SIGN_SALT}${paramsString}${dataStr}${ANDROID_SIGN_SALT}`

  const signature = md5(signStr)
  return signature
}

function generateHeadersAndParams(): {
  headers: Record<string, string>
  defaultParams: Record<string, any>
} {
  const dfid = generateDeviceId()
  const mid = generateMid()
  const clienttime = Math.floor(Date.now() / 1000)

  const headers = {
    'User-Agent': 'Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi',
    'Content-Type': 'application/json',
    dfid,
    mid,
    clienttime: clienttime.toString(),
    'kg-rc': '1',
    'kg-thash': '5d816a0',
    'kg-rec': '1',
    'kg-rf': 'B9EDA08A64250DEFFBCADDEE00F8F25F',
  }

  const defaultParams = {
    dfid,
    mid,
    uuid: '-',
    appid: KG_CONFIG.appid,
    clientver: KG_CONFIG.clientver,
    clienttime,
  }

  return { headers, defaultParams }
}

export async function sendCaptcha(
  mobile: string,
  onLog?: LogCallback
): Promise<{ success: boolean; message: string; ssaCode?: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  try {
    const { headers, defaultParams } = cachedDevice || generateHeadersAndParams()
    log(
      `${cachedDevice ? '复用缓存' : '生成'}设备信息: MID=${defaultParams.mid}, dfid=${defaultParams.dfid}`
    )

    if (!cachedDevice) {
      cachedDevice = { headers, defaultParams }
    }

    const dataMap = {
      businessid: 5,
      mobile: mobile,
      plat: 3,
    }

    const dataStr = JSON.stringify(dataMap)
    const signature = signAndroidParams(defaultParams, dataStr, log)
    log(`生成签名: ${signature}`)

    log(`请求URL: ${KG_LOGIN_BASE}/v7/send_mobile_code`)
    log(`请求体: ${dataStr}`)
    log(`查询参数: ${JSON.stringify({ ...defaultParams, signature })}`)
    log(`请求头: ${JSON.stringify(headers)}`)
    log(`Cookie: mid=${defaultParams.mid}`)

    const response = await axios({
      baseURL: KG_LOGIN_BASE,
      url: '/v7/send_mobile_code',
      method: 'POST',
      data: dataMap,
      params: { ...defaultParams, signature },
      headers: {
        ...headers,
        Cookie: `mid=${defaultParams.mid}`,
      },
      timeout: 10000,
    })

    log(`响应状态: ${response.status}`)
    log(`响应头: ${JSON.stringify(response.headers)}`)
    log(`响应数据: ${JSON.stringify(response.data)}`)

    const ssaCode = response.headers['ssa-code'] || response.headers['SSA-CODE']
    if (ssaCode) {
      log(`需要人机验证: ssa-code=${ssaCode}`)
      return {
        success: false,
        message: '需要人机验证',
        ssaCode: ssaCode,
      }
    }

    const result = response.data
    if (result.status === 1 || result.error_code === 0) {
      log('验证码发送成功')
      cachedDevice = null
      return { success: true, message: '验证码已发送' }
    } else {
      log(`发送失败: error_code=${result.error_code}, msg=${result.msg || '未知错误'}`)
      return { success: false, message: result.msg || `发送失败(${result.error_code})` }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`请求异常: ${errorMsg}`)
    if (error.response) {
      log(`HTTP状态码: ${error.response.status}`)
    }
    console.error(
      '[KUGOU][api] send_captcha_failed:',
      error instanceof Error ? error.message : error
    )
    return { success: false, message: errorMsg }
  }
}

export async function loginByPhone(
  mobile: string,
  code: string,
  onLog?: LogCallback,
  userid?: string
): Promise<{ success: boolean; data?: any; message: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  try {
    const dateTime = Date.now()
    const { headers, defaultParams } = cachedDevice || generateHeadersAndParams()

    log(`设备信息: dfid=${defaultParams.dfid}, mid=${defaultParams.mid}, cached=${!!cachedDevice}`)
    if (userid) {
      log(`指定登录 userid: ${userid}`)
    }

    const encrypt = cryptoAesEncrypt({ mobile: mobile, code: code })
    const pk = cryptoRSAEncrypt({ clienttime_ms: dateTime, key: encrypt.key }).toUpperCase()
    const params = encrypt.str
    log(`加密完成: pk长度=${pk.length}, params长度=${params.length}`)

    const dataMap: Record<string, any> = {
      plat: 1,
      support_multi: 1,
      t1: 0,
      t2: 0,
      t3: 'MCwwLDAsMCwwLDAsMCwwLDA=',
      clienttime_ms: dateTime,
      mobile: `${mobile.substring(0, 2)}*****${mobile.substring(10, 11)}`,
      key: md5(`${KG_CONFIG.appid}${ANDROID_SIGN_SALT}${KG_CONFIG.clientver}${dateTime}`),
      pk: pk,
      params: params,
    }

    if (userid) {
      dataMap.userid = userid
    }

    const dataStr = JSON.stringify(dataMap)
    const signature = signAndroidParams(defaultParams, dataStr, log)
    log(`生成签名: ${signature}`)

    log(`请求URL: https://loginserviceretry.kugou.com/v7/login_by_verifycode`)
    log(`请求体: ${dataStr.substring(0, 200)}...`)

    const response = await axios({
      baseURL: 'https://loginserviceretry.kugou.com',
      url: '/v7/login_by_verifycode',
      method: 'POST',
      data: dataMap,
      params: { ...defaultParams, signature },
      headers: {
        ...headers,
        'support-calm': '1',
        'User-Agent': 'Android16-1070-11440-130-0-LOGIN-wifi',
        Cookie: `mid=${defaultParams.mid}`,
      },
      timeout: 10000,
    })

    log(`响应状态: ${response.status}`)
    log(`响应数据: ${JSON.stringify(response.data)}`)

    const result = response.data
    if (result.status === 1 && result.data) {
      const data = { ...result.data }

      if (data.secu_params) {
        try {
          const decrypted = cryptoAesDecrypt(data.secu_params, encrypt.key)
          log(`secu_params 解密成功`)
          try {
            const tokenObj = JSON.parse(decrypted)
            Object.assign(data, tokenObj)
          } catch {
            data.token = decrypted
          }
        } catch (e: any) {
          log(`secu_params 解密失败: ${e?.message}`)
        }
      }

      const { token, userid, vip_type, vip_token, t1 } = data
      const account = extractAccountInfo(data)
      log(`登录成功: userid=${userid}, token=${token?.substring(0, 20)}...`)
      cachedDevice = null
      return {
        success: true,
        data: {
          token,
          userid,
          t1,
          dfid: defaultParams.dfid,
          mid: defaultParams.mid,
          vip_type,
          vip_token,
          nickname: account.name,
          avatar: account.avatar,
        },
        message: '登录成功',
      }
    } else {
      log(`登录失败: error_code=${result.error_code}, msg=${result.msg || '未知错误'}`)
      return { success: false, message: result.msg || `登录失败(${result.error_code})` }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`请求异常: ${errorMsg}`)
    if (error.response) {
      log(`HTTP状态码: ${error.response.status}`)
    }
    console.error('[KUGOU][api] login_failed:', error instanceof Error ? error.message : error)
    return { success: false, message: errorMsg }
  }
}

export async function refreshToken(
  token: string,
  userid: string,
  onLog?: LogCallback
): Promise<{ success: boolean; data?: any; message: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  try {
    const dateTime = Date.now()
    const { headers, defaultParams } = generateHeadersAndParams()

    log(`生成设备标识: dfid=${defaultParams.dfid}`)
    log(`生成MID: ${defaultParams.mid}`)

    const p3Encrypt = cryptoAesEncrypt(
      { clienttime: Math.floor(dateTime / 1000), token },
      { key: KG_LOGIN_AES_KEY, iv: KG_LOGIN_AES_IV }
    )
    const paramsEncrypt = cryptoAesEncrypt({})
    const pk = cryptoRSAEncrypt({ clienttime_ms: dateTime, key: paramsEncrypt.key })

    const dataMap = {
      dfid: defaultParams.dfid,
      p3: p3Encrypt.str,
      plat: 1,
      t1: 0,
      t2: 0,
      t3: 'MCwwLDAsMCwwLDAsMCwwLDA=',
      pk: pk,
      params: paramsEncrypt.str,
      userid: userid,
      clienttime_ms: dateTime,
    }

    const dataStr = JSON.stringify(dataMap)
    const signature = signAndroidParams(defaultParams, dataStr, log)
    log(`生成签名: ${signature}`)

    log(`请求URL: ${KG_LOGIN_BASE}/v5/login_by_token`)
    log(`请求体: ${dataStr}`)
    log(`查询参数: ${JSON.stringify({ ...defaultParams, signature })}`)

    const response = await axios({
      baseURL: KG_LOGIN_BASE,
      url: '/v5/login_by_token',
      method: 'POST',
      data: dataMap,
      params: { ...defaultParams, signature },
      headers,
      timeout: 10000,
    })

    log(`响应状态: ${response.status}`)
    log(`响应数据: ${JSON.stringify(response.data)}`)

    const result = response.data
    if (result.status === 1 && result.data) {
      const { token: newToken, userid: newUserid, vip_type, vip_token } = result.data
      log(`刷新成功: userid=${newUserid || userid}`)
      return {
        success: true,
        data: {
          token: newToken || token,
          userid: newUserid || userid,
          dfid: defaultParams.dfid,
          mid: defaultParams.mid,
          vip_type,
          vip_token,
        },
        message: '刷新成功',
      }
    } else {
      log(`刷新失败: error_code=${result.error_code}, msg=${result.msg || '未知错误'}`)
      return { success: false, message: result.msg || `刷新失败(${result.error_code})` }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`请求异常: ${errorMsg}`)
    if (error.response) {
      log(`HTTP状态码: ${error.response.status}`)
    }
    console.error(
      '[KUGOU][api] refresh_login_failed:',
      error instanceof Error ? error.message : error
    )
    return { success: false, message: errorMsg }
  }
}

export async function getVerifyInfo(
  eventid: string,
  onLog?: LogCallback
): Promise<{ success: boolean; data?: any; message: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  try {
    const { headers, defaultParams } = generateHeadersAndParams()

    const dataMap = {
      eventid: eventid,
      userid: 0,
      platid: 2,
      rtype: 1,
      wasm: 1,
      i: '',
      sid: '',
      edt: '',
    }

    const dataStr = JSON.stringify(dataMap)
    const signature = signAndroidParams(defaultParams, dataStr, log)

    log(`请求URL: ${KG_API_BASE}/verifyservice/v3/get_verify_info`)

    const response = await axios({
      baseURL: KG_API_BASE,
      url: '/verifyservice/v3/get_verify_info',
      method: 'POST',
      data: dataMap,
      params: { ...defaultParams, signature },
      headers: {
        ...headers,
        Cookie: `mid=${defaultParams.mid}`,
      },
      timeout: 10000,
    })

    log(`响应状态: ${response.status}`)
    log(`响应数据: ${JSON.stringify(response.data)}`)

    const result = response.data
    if (result.status === 1 && result.data) {
      log('获取验证信息成功')
      return { success: true, data: result.data, message: '获取成功' }
    } else {
      log(`获取失败: ${result.msg || '未知错误'}`)
      return { success: false, message: result.msg || '获取失败' }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`请求异常: ${errorMsg}`)
    return { success: false, message: errorMsg }
  }
}

export async function verifyUserInfo(
  eventid: string,
  vType: number,
  verifycode: string,
  sid: string,
  edt: string,
  onLog?: LogCallback
): Promise<{ success: boolean; message: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  log(`=== verifyUserInfo 开始 ===`)
  log(`入参: eventid=${eventid}, vType=${vType}, sid长度=${sid.length}, edt长度=${edt.length}`)

  try {
    const { headers, defaultParams } = cachedDevice || generateHeadersAndParams()
    log(`设备信息: mid=${defaultParams.mid}, dfid=${defaultParams.dfid}, cached=${!!cachedDevice}`)

    let finalSid = sid
    let finalEdt = edt
    if (!finalSid || !finalEdt) {
      log(`sid/edt 为空，开始生成...`)
      try {
        const simulate = generateSidEdt(defaultParams.mid, '0', defaultParams.dfid)
        finalSid = simulate.sid
        finalEdt = simulate.edt
        log(`sid/edt 生成成功, sid长度=${finalSid.length}, edt长度=${finalEdt.length}`)
      } catch (genError: any) {
        log(`sid/edt 生成失败: ${genError?.message}`)
      }
    }

    log(`开始生成 pk/params...`)

    const encrypt = cryptoAesEncrypt(vType === 32 ? { code: verifycode } : {})
    const pk = cryptoRSAEncrypt({ key: encrypt.key }).toUpperCase()
    const params = encrypt.str
    log(`pk长度=${pk.length}, params长度=${params.length}, key=${encrypt.key}`)

    let dataMap: any = {
      eventid: eventid,
      userid: 0,
      platid: 2,
      v_type: vType,
      wasm: 1,
      i: '',
      sid: finalSid,
      edt: finalEdt,
    }

    if (vType === 23) {
      dataMap = {
        ...dataMap,
        verifycode: verifycode,
        pk: pk,
        params: params,
      }
    }

    if (vType === 32) {
      dataMap = {
        ...dataMap,
        code: verifycode,
        pk: pk,
        params: params,
      }
    }

    const dataStr = JSON.stringify(dataMap)
    log(`请求体: ${dataStr.substring(0, 300)}...`)

    const queryParams = { ...defaultParams, clientver: 11510 }
    const signature = signAndroidParams(queryParams, dataStr, log)

    log(`最终签名: ${signature}`)
    log(`请求URL: https://verifyservice.kugou.com/v4/verify_user_info`)

    const response = await axios({
      baseURL: 'https://verifyservice.kugou.com',
      url: '/v4/verify_user_info',
      method: 'POST',
      data: dataMap,
      params: { ...queryParams, signature },
      headers: {
        ...headers,
        Cookie: `mid=${defaultParams.mid}`,
      },
      timeout: 10000,
    })

    log(`响应状态: ${response.status}`)
    log(`响应数据: ${JSON.stringify(response.data)}`)

    const result = response.data
    if (result.status === 1 || result.error_code === 0) {
      log('=== verifyUserInfo 验证成功 ===')
      return { success: true, message: '验证成功' }
    } else {
      log(`=== verifyUserInfo 验证失败: ${result.msg || result.data || '未知错误'} ===`)
      return { success: false, message: result.msg || result.data || '验证失败' }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`=== verifyUserInfo 异常: ${errorMsg} ===`)
    return { success: false, message: errorMsg }
  }
}

export function buildCookieString(data: {
  userid?: string
  token?: string
  t1?: string
  dfid?: string
  mid?: string
  nickname?: string
  avatar?: string
}): string {
  const parts = []
  if (data.userid) {
    parts.push(`KugooID=${data.userid}`)
    parts.push(`userid=${data.userid}`)
  }
  if (data.token) {
    parts.push(`t=${data.token}`)
    parts.push(`token=${data.token}`)
  }
  if (data.t1) parts.push(`t1=${data.t1}`)
  if (data.dfid) parts.push(`dfid=${data.dfid}`)
  if (data.mid) parts.push(`mid=${data.mid}`)
  if (data.nickname) parts.push(`lx_nickname=${encodeURIComponent(data.nickname)}`)
  if (data.avatar) parts.push(`lx_avatar=${encodeURIComponent(data.avatar)}`)
  return parts.join('; ')
}

function cookieToJson(cookie: string): Record<string, string> {
  const result: Record<string, string> = {}
  if (!cookie) return result
  cookie.split(';').forEach((pair) => {
    const [key, ...rest] = pair.split('=')
    if (key && rest.length) result[key.trim()] = rest.join('=').trim()
  })
  return result
}
export async function getUserInfo(cookie: string, isolated = false): Promise<{
  success: boolean
  data?: { name: string; avatar: string; userId: string }
  message: string
}> {
  const cookieObj = cookieToJson(cookie)
  const userid = cookieObj.userid || cookieObj.KugooID || ''
  const token = cookieObj.token || cookieObj.t || ''
  const cookieName = cookieObj.lx_nickname ? decodeURIComponent(cookieObj.lx_nickname) : ''
  const cookieAvatar = cookieObj.lx_avatar ? decodeURIComponent(cookieObj.lx_avatar) : ''
  if (!userid || !token) return { success: false, message: '缺少 userid 或 token' }

  try {
    const clienttime = Date.now()
    const mid = cookieObj.mid || generateMid()
    const data = {
      p: cryptoRSAEncrypt({ clienttime, token }).toUpperCase(),
      appid: KG_CONFIG.appid,
      mid,
      clientver: KG_CONFIG.clientver,
      source: 0,
      clienttime,
      uuid: '-',
      userid: Number(userid),
      key: signParamsKey(String(clienttime)),
    }
    const headers = { Cookie: `userid=${userid}; token=${token}; mid=${mid}` }
    let body
    if (isolated) {
      const response = await fetchIsolatedProfile('https://relation.user.kugou.com/v1/get_my_userinfo', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: data,
      })
      if (response.statusCode === 401 || response.statusCode === 403) throw new Error('Cookie 无效')
      if (response.statusCode !== 200) throw new Error('酷狗账号验证失败')
      body = response.body
    } else {
      body = (await axios({
        baseURL: 'http://relation.user.kugou.com',
        url: '/v1/get_my_userinfo',
        method: 'POST',
        data,
        headers: { Host: 'relation.user.kugou.com', ...headers },
        timeout: 10000,
      })).data
    }
    if (body?.status !== 1 && body?.error_code !== 0) {
      if (isolated) throw new Error('酷狗账号验证失败')
      throw new Error(body?.msg || `酷狗账号接口失败(${body?.error_code ?? 'unknown'})`)
    }
    const info = extractAccountInfo(body)
    if (isolated && (!info.userId || String(info.userId) !== userid)) throw new Error('酷狗账号验证失败')
    return {
      success: true,
      data: {
        name: info.name || cookieName || `酷狗音乐用户 ${userid}`,
        avatar: info.avatar || normalizeAccountAvatar(cookieAvatar),
        userId: info.userId || userid,
      },
      message: '获取成功',
    }
  } catch (error: unknown) {
    return { success: false, message: error instanceof Error ? error.message : '网络错误' }
  }
}

export async function getUserPlaylists(
  cookie: string,
  onLog?: LogCallback
): Promise<{ success: boolean; data?: any; message: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  const cookieObj = cookieToJson(cookie)
  const userid = cookieObj.userid || cookieObj.KugooID || ''
  const token = cookieObj.token || cookieObj.t || ''

  if (!userid || !token) {
    markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置，请前往设置更新')
    return { success: false, message: '缺少 userid 或 token' }
  }

  try {
    const { headers, defaultParams } = generateHeadersAndParams()
    if (cookieObj.dfid) defaultParams.dfid = cookieObj.dfid
    if (cookieObj.mid) defaultParams.mid = cookieObj.mid

    const rows = new Map()
    const pageSize = 100
    for (let page = 1; ; page++) {
      const dataMap = {
        userid,
        token,
        total_ver: 979,
        type: 2,
        page,
        pagesize: pageSize,
      }

      const dataStr = JSON.stringify(dataMap)
      const queryParams = { ...defaultParams, plat: 1, userid: Number(userid), token }
      const signature = signAndroidParams(queryParams, dataStr, log)

      const response = await axios({
        baseURL: 'https://gateway.kugou.com',
        url: '/v7/get_all_list',
        method: 'POST',
        data: dataMap,
        params: { ...queryParams, signature },
        headers: {
          ...headers,
          dfid: cookieObj.dfid || headers.dfid,
          mid: cookieObj.mid || headers.mid,
          'x-router': 'cloudlist.service.kugou.com',
          Cookie: `mid=${cookieObj.mid || defaultParams.mid}`,
          'Content-Type': undefined,
        },
        timeout: 10000,
      })

      const result = response.data
      const total = result?.data?.list_count
      const pageRows = result?.data?.info ?? (total === 0 ? [] : null)
      if (result?.status !== 1 || !Array.isArray(pageRows)) {
        log('获取失败: error_code=' + result?.error_code)
        return { success: false, message: '获取失败(' + result?.error_code + ')' }
      }
      const before = rows.size
      for (const item of pageRows) rows.set(String(item.global_collection_id || item.listid), item)
      if (Number(total) > 0 ? rows.size >= Number(total) : pageRows.length < pageSize) break
      if (before === rows.size) return { success: false, message: '获取完整酷狗歌单失败' }
    }
    const myUserId = Number(userid)
    /*
      First positive candidate wins: `??` would stop at a present-but-zero field and lose the
      real count behind it, which is exactly the case this fallback has to survive.
      `songcount` is tried before `count` on purpose: the other KuGou modules read the song
      count from `songcount` (songList.js:194, artist.js:21), so a bare `count` on this payload
      is most likely a different quantity (a user report of "30 songs shows 1" matches exactly
      that: `count` was truthy and small while the real total sat elsewhere).
    */
    const pickCount = (item: any): number => {
      for (const key of [
        'songcount',
        'song_count',
        'songCount',
        'songNum',
        'songnum',
        'music_num',
        'count',
      ]) {
        const value = Number(item?.[key])
        if (Number.isFinite(value) && value > 0) return value
      }
      return 0
    }
    const allList = [...rows.values()].map((item: any) => {
      let cover = item.pic || ''
      if (cover && cover.includes('{size}')) {
        cover = cover.replace('{size}', '400')
      }
      const isFavorites = item.is_def === 2
      const isCollected = item.list_create_userid !== myUserId || item.type === 1
      return {
        id: item.global_collection_id || String(item.listid),
        listid: item.listid,
        name: item.name || '',
        cover,
        songCount: pickCount(item),
        desc: item.intro || '',
        isFavorites,
        isDef: item.is_def || 0,
        isCollected,
      }
    })
    const createdList = allList.filter((p: any) => !p.isCollected)
    const collectedList = allList.filter((p: any) => p.isCollected)
    createdList.sort((a: any, b: any) => {
      if (a.isDef === 2) return -1
      if (b.isDef === 2) return 1
      if (a.isDef === 1) return -1
      if (b.isDef === 1) return 1
      return 0
    })
    const emptyCoverPlaylists = createdList.filter((p: any) => !p.cover && p.songCount > 0)
    for (const playlist of emptyCoverPlaylists) {
      try {
        const songsResult = await getPlaylistSongs(cookie, playlist.id, 1, 1)
        if (songsResult.success && songsResult.data?.list?.length) {
          const firstSong = songsResult.data.list[0]
          playlist.cover = firstSong.img || ''
        }
      } catch (e) {
        log(`获取歌单\"${playlist.name}\"封面失败: ${e}`)
      }
    }
    return {
      success: true,
      data: { createdList, collectedList, total: allList.length },
      message: '获取成功',
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`异常: ${errorMsg}`)
    return { success: false, message: errorMsg }
  }
}

function signParamsKey(data: string): string {
  const result = stringMd5(`${KG_CONFIG.appid}${ANDROID_SIGN_SALT}${KG_CONFIG.clientver}${data}`)
  return result
}

export async function subscribePlaylist(
  cookie: string,
  playlistInfo: {
    name: string
    list_create_userid: number
    list_create_listid: number
    list_create_gid?: string
    type?: number
    is_pri?: number
  },
  onLog?: LogCallback
): Promise<{ success: boolean; message: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  const cookieObj = cookieToJson(cookie)
  const userid = cookieObj.userid || cookieObj.KugooID || ''
  const token = cookieObj.token || cookieObj.t || ''

  if (!userid || !token) {
    markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置，请前往设置更新')
    return { success: false, message: '缺少 userid 或 token' }
  }

  const type = playlistInfo.type ?? 1

  try {
    const { headers, defaultParams } = generateHeadersAndParams()
    const clienttime = Math.floor(Date.now() / 1000)

    const dataMap: any = {
      userid: Number(userid),
      token,
      total_ver: 0,
      name: playlistInfo.name,
      type,
      source: 1,
      is_pri: playlistInfo.is_pri || 0,
      list_create_userid: playlistInfo.list_create_userid,
      list_create_listid: playlistInfo.list_create_listid,
      list_create_gid: playlistInfo.list_create_gid || '',
      from_shupinmv: 0,
    }

    const dataStr = JSON.stringify(dataMap)
    const queryParams =
      type === 0
        ? {
            ...defaultParams,
            last_time: clienttime,
            last_area: 'gztx',
            userid: Number(userid),
            token,
          }
        : { ...defaultParams }
    const signature = signAndroidParams(queryParams, dataStr, log)

    const fullUrl = 'https://gateway.kugou.com/cloudlist.service/v5/add_list'
    const fullHeaders: Record<string, string> = {
      ...headers,
      dfid: cookieObj.dfid || headers.dfid,
      mid: cookieObj.mid || headers.mid,
      Cookie: `mid=${cookieObj.mid || defaultParams.mid}`,
    }
    delete fullHeaders['Content-Type']

    const response = await axios({
      url: fullUrl,
      method: 'POST',
      data: dataMap,
      params: { ...queryParams, signature },
      headers: fullHeaders,
      timeout: 10000,
    })

    const result = response.data
    if (result.status === 1 || result.error_code === 0) {
      return { success: true, message: `${type === 1 ? '收藏' : '新建'}成功` }
    } else {
      log(`操作失败: error_code=${result.error_code}`)
      return { success: false, message: `操作失败(${result.error_code})` }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`异常: ${errorMsg}`)
    return { success: false, message: errorMsg }
  }
}

export async function unsubscribePlaylist(
  cookie: string,
  listid: number,
  onLog?: LogCallback
): Promise<{ success: boolean; message: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  const cookieObj = cookieToJson(cookie)
  const userid = cookieObj.userid || cookieObj.KugooID || ''
  const token = cookieObj.token || cookieObj.t || ''

  if (!userid || !token) {
    markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置，请前往设置更新')
    return { success: false, message: '缺少 userid 或 token' }
  }

  try {
    const clienttime = Math.floor(Date.now() / 1000)

    const dataMap = {
      listid: Number(listid),
      total_ver: 0,
      type: 1,
    }

    const aesEncrypt = playlistAesEncrypt(dataMap)
    const rsaData = { aes: aesEncrypt.key, uid: userid, token }
    const p = rsaEncrypt2(JSON.stringify(rsaData)).toUpperCase()

    const { headers, defaultParams } = generateHeadersAndParams()

    if (cookieObj.dfid) defaultParams.dfid = cookieObj.dfid
    if (cookieObj.mid) defaultParams.mid = cookieObj.mid

    const paramsMap: Record<string, any> = {
      ...defaultParams,
      clienttime,
      key: signParamsKey(clienttime.toString()),
      last_area: 'gztx',
      last_time: clienttime,
      p,
    }
    if (token) paramsMap['token'] = token
    if (userid && userid !== '0') paramsMap['userid'] = userid

    const signature = signAndroidParams(paramsMap, aesEncrypt.str, log)

    const fullUrl = 'https://gateway.kugou.com/v2/delete_list'
    const fullHeaders: Record<string, string> = {
      ...headers,
      dfid: cookieObj.dfid || headers.dfid,
      mid: cookieObj.mid || headers.mid,
      'x-router': 'cloudlist.service.kugou.com',
      Cookie: `mid=${cookieObj.mid || defaultParams.mid}`,
    }
    delete fullHeaders['Content-Type']

    const queryString = Object.entries({ ...paramsMap, signature })
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&')
    const fetchUrl = `${fullUrl}?${queryString}`

    const fetchResponse = await fetch(fetchUrl, {
      method: 'POST',
      headers: fullHeaders,
      body: aesEncrypt.str,
    })

    const arrayBuffer = await fetchResponse.arrayBuffer()
    const uint8Array = new Uint8Array(arrayBuffer)

    let result: any
    try {
      const textDecoder = new TextDecoder('utf-8')
      const text = textDecoder.decode(uint8Array)
      result = JSON.parse(text)
    } catch {
      const base64Str = Buffer.from(uint8Array).toString('base64')
      result = playlistAesDecrypt({ str: base64Str, key: aesEncrypt.key })
    }

    if (result && (result.status === 1 || result.error_code === 0)) {
      return { success: true, message: '删除成功' }
    } else {
      log(`删除失败: ${JSON.stringify(result)}`)
      return { success: false, message: `删除失败(${result?.error_code || 'unknown'})` }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`异常: ${errorMsg}`)
    return { success: false, message: errorMsg }
  }
}

export async function removeSongsFromPlaylist(
  cookie: string,
  listid: number,
  fileids: number[],
  onLog?: LogCallback
): Promise<{ success: boolean; message: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  const cookieObj = cookieToJson(cookie)
  const userid = cookieObj.userid || cookieObj.KugooID || ''
  const token = cookieObj.token || cookieObj.t || ''

  if (!userid || !token) {
    markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置，请前往设置更新')
    return { success: false, message: '缺少 userid 或 token' }
  }

  try {
    const { headers, defaultParams } = generateHeadersAndParams()

    const resource = fileids.map((id) => ({ fileid: Number(id) }))

    const dataMap = {
      listid: Number(listid),
      userid: Number(userid),
      data: resource,
      type: 0,
      token,
      list_ver: 0,
    }

    const dataStr = JSON.stringify(dataMap)
    const signature = signAndroidParams(defaultParams, dataStr, log)

    const fullUrl = 'https://gateway.kugou.com/v4/delete_songs'
    const fullHeaders: Record<string, string> = {
      ...headers,
      dfid: cookieObj.dfid || headers.dfid,
      mid: cookieObj.mid || headers.mid,
      'x-router': 'cloudlist.service.kugou.com',
      Cookie: `mid=${cookieObj.mid || defaultParams.mid}`,
    }
    delete fullHeaders['Content-Type']

    const response = await axios({
      url: fullUrl,
      method: 'POST',
      data: dataMap,
      params: { ...defaultParams, signature },
      headers: fullHeaders,
      timeout: 10000,
    })

    const result = response.data
    if (result.status === 1 || result.error_code === 0) {
      return { success: true, message: '删除成功' }
    } else {
      log(`删除失败: error_code=${result.error_code}`)
      return { success: false, message: result.msg || `删除失败(${result.error_code})` }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`异常: ${errorMsg}`)
    return { success: false, message: errorMsg }
  }
}

export async function addSongToPlaylist(
  cookie: string,
  listid: number,
  songInfo: { name: string; hash: string; album_id?: number; mixsongid?: number },
  onLog?: LogCallback
): Promise<{ success: boolean; message: string; song?: Record<string, unknown> | null }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  const cookieObj = cookieToJson(cookie)
  const userid = cookieObj.userid || cookieObj.KugooID || ''
  const token = cookieObj.token || cookieObj.t || ''

  if (!userid || !token) {
    markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置，请前往设置更新')
    return { success: false, message: '缺少 userid 或 token' }
  }

  try {
    const { headers, defaultParams } = generateHeadersAndParams()
    const clienttime = Math.floor(Date.now() / 1000)

    const resource = [
      {
        number: 1,
        name: songInfo.name || '',
        hash: songInfo.hash || '',
        size: 0,
        sort: 0,
        timelen: 0,
        bitrate: 0,
        album_id: songInfo.album_id || 0,
        mixsongid: songInfo.mixsongid || 0,
      },
    ]

    const dataMap = {
      userid: Number(userid),
      token,
      listid,
      list_ver: 0,
      type: 0,
      slow_upload: 1,
      scene: 'false;null',
      data: resource,
    }

    const dataStr = JSON.stringify(dataMap)

    const queryParams = {
      ...defaultParams,
      last_time: clienttime,
      last_area: 'gztx',
      userid: Number(userid),
      token,
    }

    const signature = signAndroidParams(queryParams, dataStr, log)

    const fullUrl = 'https://gateway.kugou.com/cloudlist.service/v6/add_song'
    const fullHeaders: Record<string, string> = {
      ...headers,
      dfid: cookieObj.dfid || headers.dfid,
      mid: cookieObj.mid || headers.mid,
      Cookie: `mid=${cookieObj.mid || defaultParams.mid}`,
    }
    delete fullHeaders['Content-Type']

    const response = await axios({
      url: fullUrl,
      method: 'POST',
      data: dataMap,
      params: { ...queryParams, signature },
      headers: fullHeaders,
      timeout: 10000,
    })

    const result = response.data
    if (result.status === 1 || result.error_code === 0) {
      const info: unknown = result.data?.info
      const row: unknown = Array.isArray(info) && info.length === 1 ? info[0] : null
      const song =
        row && typeof row === 'object' && !Array.isArray(row)
          ? (row as Record<string, unknown>)
          : null
      const fileId =
        typeof song?.fileid === 'number' || typeof song?.fileid === 'string'
          ? Number(song.fileid)
          : 0
      const requestedHash =
        typeof songInfo.hash === 'string' ? songInfo.hash.trim().toLowerCase() : ''
      const matchingHash =
        requestedHash !== '' &&
        typeof song?.hash === 'string' &&
        song.hash.trim().toLowerCase() === requestedHash
      const addedSong = Number.isSafeInteger(fileId) && fileId > 0 && matchingHash ? song : null
      return { success: true, message: '添加成功', song: addedSong }
    } else {
      log(
        `添加失败: error_code=${result.error_code}, msg=${result.msg}, data=${JSON.stringify(result.data)}`
      )
      return { success: false, message: result.msg || `添加失败(${result.error_code})` }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`异常: ${errorMsg}`)
    return { success: false, message: errorMsg }
  }
}

export async function addSongsToPlaylist(
  cookie: string,
  listid: number,
  songsInfo: Array<{ name: string; hash: string; album_id?: number; mixsongid?: number }>,
  onLog?: LogCallback
): Promise<{ success: boolean; message: string; addedCount: number | null }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  const cookieObj = cookieToJson(cookie)
  const userid = cookieObj.userid || cookieObj.KugooID || ''
  const token = cookieObj.token || cookieObj.t || ''

  if (!userid || !token) {
    markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置，请前往设置更新')
    return { success: false, message: '缺少 userid 或 token', addedCount: 0 }
  }

  if (!songsInfo.length) {
    return { success: true, message: '无歌曲需要添加', addedCount: 0 }
  }

  try {
    const { headers, defaultParams } = generateHeadersAndParams()
    const clienttime = Math.floor(Date.now() / 1000)

    const resource = songsInfo.map((song, index) => ({
      number: index + 1,
      name: song.name || '',
      hash: song.hash || '',
      size: 0,
      sort: 0,
      timelen: 0,
      bitrate: 0,
      album_id: song.album_id || 0,
      mixsongid: song.mixsongid || 0,
    }))

    const dataMap = {
      userid: Number(userid),
      token,
      listid,
      list_ver: 0,
      type: 0,
      slow_upload: 1,
      scene: 'false;null',
      data: resource,
    }

    const dataStr = JSON.stringify(dataMap)

    const queryParams = {
      ...defaultParams,
      last_time: clienttime,
      last_area: 'gztx',
      userid: Number(userid),
      token,
    }

    const signature = signAndroidParams(queryParams, dataStr, log)

    const fullUrl = 'https://gateway.kugou.com/cloudlist.service/v6/add_song'
    const fullHeaders: Record<string, string> = {
      ...headers,
      dfid: cookieObj.dfid || headers.dfid,
      mid: cookieObj.mid || headers.mid,
      Cookie: `mid=${cookieObj.mid || defaultParams.mid}`,
    }
    delete fullHeaders['Content-Type']

    const response = await axios({
      url: fullUrl,
      method: 'POST',
      data: dataMap,
      params: { ...queryParams, signature },
      headers: fullHeaders,
      timeout: 30000,
    })

    const result = response.data
    if (result.status === 1 || result.error_code === 0) {
      const addedCount = Array.isArray(result.data?.info) ? result.data.info.length : null
      return { success: true, message: '添加成功', addedCount }
    } else {
      log(
        `批量添加失败: error_code=${result.error_code}, msg=${result.msg}, data=${JSON.stringify(result.data)}`
      )
      return {
        success: false,
        message: result.msg || `添加失败(${result.error_code})`,
        addedCount: 0,
      }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`异常: ${errorMsg}`)
    return { success: false, message: errorMsg, addedCount: 0 }
  }
}

export async function getPlaylistSongs(
  cookie: string,
  globalCollectionId: string,
  page: number = 1,
  pagesize: number = 100,
  onLog?: LogCallback
): Promise<{ success: boolean; data?: any; message: string }> {
  const log = (msg: string) => emitErrorLog(msg, onLog)

  const cookieObj = cookieToJson(cookie)

  try {
    const { headers, defaultParams } = generateHeadersAndParams()
    if (cookieObj.dfid) defaultParams.dfid = cookieObj.dfid
    if (cookieObj.mid) defaultParams.mid = cookieObj.mid

    const begin_idx = (page - 1) * pagesize
    const paramsMap = {
      ...defaultParams,
      area_code: 1,
      begin_idx,
      plat: 1,
      type: 1,
      mode: 1,
      personal_switch: 1,
      extend_fields: 'abtags,hot_cmt,popularization',
      pagesize,
      global_collection_id: globalCollectionId,
    }

    const signature = signAndroidParams(paramsMap, '', log)

    const fullUrl = 'https://gateway.kugou.com/pubsongs/v2/get_other_list_file_nofilt'
    const fullHeaders: Record<string, string> = {
      ...headers,
      dfid: cookieObj.dfid || headers.dfid,
      mid: cookieObj.mid || headers.mid,
      Cookie: `mid=${cookieObj.mid || defaultParams.mid}`,
    }
    delete fullHeaders['Content-Type']

    const response = await axios({
      url: fullUrl,
      method: 'GET',
      params: { ...paramsMap, signature },
      headers: fullHeaders,
      timeout: 10000,
    })

    const result = response.data
    if (result.status === 1 && result.data) {
      const list = (result.data.songs || []).map((item: any, index: number) => ({
        id: `${item.audio_id || ''}_${item.hash || ''}`,
        songmid: String(item.audio_id || item.hash || ''),
        name: item.songname || item.filename || item.name || '',
        singer: item.singername || '',
        albumName: item.album_name || '',
        albumMid: '',
        img: item.image
          ? `https://imge.kugou.com/stdmusic/${item.image.replace('{size}', '400')}`
          : '',
        interval: item.duration ? formatPlayTime(Math.floor(item.duration / 1000)) : '',
        source: 'kg',
        order: index,
        fileId: item.fileid || 0,
        hash: item.hash || '',
        albumId: item.album_id || 0,
        mixSongId: item.mixsongid || 0,
      }))
      return { success: true, data: { list, total: result.data.total || list.length } }
    } else {
      return { success: false, message: `获取失败(${result.error_code})` }
    }
  } catch (error: any) {
    const errorMsg = error.response?.data
      ? JSON.stringify(error.response.data)
      : error.message || '网络错误'
    log(`异常: ${errorMsg}`)
    return { success: false, message: errorMsg }
  }
}
