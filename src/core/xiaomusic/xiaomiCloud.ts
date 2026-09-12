import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { log } from '@/utils/log'
import CookieManager from '@react-native-cookies/cookies'
import { rewriteForSpeaker } from './localProxy'
import { refreshXiaomiCookie } from './xiaomiCookieRefresh'

// 纯手机直连小米云，替代「电脑上跑 xiaomusic 服务器」的方案。
// 对应 Python 包 miservice 的 MiAccount + MiNAService，
import { emitXiaomiSeekTrace } from '@/core/xiaomusic/seekLog'
// 接口契约已用真实账号 Cookie 在 PC 上逐一验证通过。

const MINA_BASE = 'https://api2.mina.mi.com'
const UA =
  'MiHome/6.0.103 (com.xiaomi.mihome; build:6.0.103.1; iOS 14.4.0) Alamofire/6.0.103 MICO/iOSApp/appStore/6.0.103'

// 这些硬件走 player_play_music（带 audio_id 的播放方式）
const PLAY_MUSIC_HW = [
  'LX04',
  'LX05',
  'L05B',
  'L05C',
  'L06',
  'L06A',
  'X08A',
  'X10A',
  'X08C',
  'X08E',
  'X8F',
  'OH2P',
]

function getRandom(n: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
  let s = ''
  for (let i = 0; i < n; i++) s += chars[Math.floor(Math.random() * chars.length)]
  return s
}

function parseCookie(cookie: string): Record<string, string> {
  const out: Record<string, string> = {}
  cookie.split(';').forEach((p) => {
    const idx = p.indexOf('=')
    if (idx < 0) return
    const k = p.slice(0, idx).trim()
    const v = p.slice(idx + 1).trim()
    if (k) out[k] = v
  })
  return out
}

function cookieString(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
}

export interface XiaomiToken {
  userId: string
  serviceToken: string
  deviceId?: string
}

/**
 * 未登录/未配置小米账号类错误。
 * UI 层 catch 到该错误时静默处理（不弹「获取设备列表失败…」类提示），
 * 其余真实错误（网络/HTTP/服务端异常）照常展示。
 */
export class XiaomiNotLoggedInError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'XiaomiNotLoggedInError'
  }
}

let token: XiaomiToken | null = null
let lastMissingServiceTokenCookie = ''

/**
 * 从共享 cookie store 实时读取 serviceToken。
 * sts 由隐藏 WebView 加载并携带护照 Cookie 后，服务端回写 MiNA 的 serviceToken，
 * Set-Cookie 落在 `sts.api.io.mi.com` 域（也可能没有显式 Domain，需按 sts 域读取）；
 * 个别情况下会落到 `api2.mina.mi.com` / `mina.mi.com`。这三者命中的都是真正的 MiNA
 * token，优先采用。`account.xiaomi.com` 上同名的 serviceToken 是通行证(passport)
 * token，不能用于 MiNA，仅作最后兜底。
 */
const SERVICE_TOKEN_CANDIDATES = [
  'https://api2.mina.mi.com/sts',
  'https://api2.mina.mi.com',
  'https://sts.api.io.mi.com/sts',
  'https://sts.api.io.mi.com',
  'https://mina.mi.com/sts',
  'https://mina.mi.com',
  'https://account.xiaomi.com',
]

const readServiceTokenFromStore = async (): Promise<string> => {
  let fallback = ''
  for (const url of SERVICE_TOKEN_CANDIDATES) {
    try {
      const cookies = await CookieManager.get(url, true)
      const keys = cookies ? Object.keys(cookies) : []
      const st = (cookies as any)?.serviceToken?.value
      log.info(
        `[账号登录] [小米登录] 读cookie 域=${url} 全部key=[${keys.join(',')}] serviceToken存在=${!!st} 前缀=${st ? st.slice(0, 18) : '空'} 长度=${st ? st.length : 0}`
      )
      if (st) {
        log.info(
          `[账号登录] [小米登录] 从 cookie store 读取到 serviceToken，域=${url} 长度=`,
          st.length,
          ' 前缀=',
          st.slice(0, 18)
        )
        if (
          url.startsWith('https://sts.api.io.mi.com') ||
          url.startsWith('https://api2.mina.mi.com') ||
          url.startsWith('https://mina.mi.com')
        ) {
          return st
        }
        if (!fallback) fallback = st
      }
    } catch (e) {
      log.warn(`[账号登录] [小米登录] 读取 cookie store 失败，域=${url}`, e)
    }
  }
  if (fallback) {
    log.warn(
      '[账号登录] [小米登录] 未从 MiNA 域读到 serviceToken，仅拿到 account.xiaomi.com 的 passport token（可能 401）'
    )
  }
  return fallback
}

/**
 * 组装小米云 token。
 * serviceToken 由登录流程（XiaomiWebLoginModal）通过 WebView 走 sts 换取后
 * 存入 setting 的 common.xiaomi_service_token；此处优先从 cookie store 实时读取，
 * 其次用 setting；不再用 fetch 换（RN 的 fetch 读不到 Set-Cookie，且 clientSign
 * 需对齐 Python 的 parse.quote）。
 */
/** 生成随机 16 位 hex deviceId（小米云会话标识）。 */
function genDeviceId(): string {
  const chars = '0123456789abcdef'
  let s = ''
  for (let i = 0; i < 16; i++) s += chars[Math.floor(Math.random() * 16)]
  return s
}

export const loginWithCookie = async (cookie: string): Promise<XiaomiToken> => {
  const cookies = parseCookie(cookie)
  const userId = cookies['userId'] || ''
  const settingToken = (settingState.setting['common.xiaomi_service_token'] || '').trim()
  const storeToken = await readServiceTokenFromStore()
  // 优先用「登录流程已验证过」的 setting 值（handleGetCookie 仅在确认真拿到 MiNA
  // token 时才写入）；否则回退到 cookie store 实时读取。
  let serviceToken = settingToken || storeToken
  // 部分 cookie 实现读回时 serviceToken 可能带百分号编码（如 %26），
  // 直接发出去小米云不认，会 401。若含 % 则解码一次（base64 本身不含 %）。
  if (serviceToken.includes('%')) {
    try {
      serviceToken = decodeURIComponent(serviceToken)
    } catch {}
  }
  log.info(
    '[账号登录] [小米登录] 开始登录：userId 是否存在=',
    !!userId,
    ' serviceToken 来源=',
    settingToken ? 'setting(已验证)' : storeToken ? 'cookieStore' : '无',
    ' 长度=',
    serviceToken.length,
    ' 前缀=',
    serviceToken.slice(0, 18)
  )
  if (!userId) {
    if (lastMissingServiceTokenCookie !== cookie) {
      lastMissingServiceTokenCookie = cookie
      log.error('[账号登录] [小米登录] 登录中止：Cookie 缺少 userId')
    }
    throw new XiaomiNotLoggedInError('Cookie 缺少 userId，请重新登录小米账号')
  }
  if (!serviceToken) {
    if (lastMissingServiceTokenCookie !== cookie) {
      lastMissingServiceTokenCookie = cookie
      log.error('[账号登录] [小米登录] 登录中止：未找到 serviceToken，需重新登录小米账号获取')
    }
    throw new XiaomiNotLoggedInError(
      '尚未获取 serviceToken，请重新登录小米账号（登录成功后会自动获取）'
    )
  }
  lastMissingServiceTokenCookie = ''
  const deviceId = genDeviceId()
  token = { userId, serviceToken, deviceId }
  log.info('[账号登录] [小米登录] 登录成功（使用已获取的 serviceToken），deviceId=', deviceId)
  return token
}

const ensureToken = async (): Promise<XiaomiToken> => {
  if (token) return token
  const cookie = (settingState.setting['common.xiaomi_cookie'] || '').trim()
  if (!cookie) {
    throw new XiaomiNotLoggedInError('未配置小米 Cookie，请先在「设置 - 平台设置」登录小米账号')
  }
  return loginWithCookie(cookie)
}

/**
 * 统一的小米云请求；data 存在则 POST(form)，否则 GET。
 * baseUrl 默认 MINA_BASE，可覆盖为 userprofile.mina.mi.com 等其他 Mi 域名。
 */
const miRequestOnce = async (
  uri: string,
  data?: Record<string, string>,
  baseUrl?: string
): Promise<any> => {
  const base = baseUrl ?? MINA_BASE
  const t = await ensureToken()
  const cookieObj: Record<string, string> = { userId: t.userId, serviceToken: t.serviceToken }
  if (t.deviceId) cookieObj.deviceId = t.deviceId
  const requestId = 'app_ios_' + getRandom(30)
  const headers: Record<string, string> = {
    'User-Agent': UA,
    Cookie: cookieString(cookieObj),
  }
  let url = base + uri
  let body: string | undefined
  if (data) {
    body = new URLSearchParams({ ...data, requestId }).toString()
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
  } else {
    url += (url.includes('?') ? '&' : '?') + 'requestId=' + requestId
  }

  const resp = await fetch(url, { method: data ? 'POST' : 'GET', headers, body })
  const text = await resp.text()
  if (!resp.ok) {
    log.error(
      '[小爱控制] [小米云] HTTP 请求失败 method=',
      data ? 'POST' : 'GET',
      ' uri=',
      uri,
      ' status=',
      resp.status,
      ' 响应体(前300字符)=',
      text.slice(0, 300)
    )
    if (resp.status === 401) {
      token = null
      try {
        await updateSetting({ 'common.xiaomi_service_token': '' })
      } catch {}
      log.warn('[小爱控制] [小米云] 401 鉴权失败，准备自动刷新 CK')
    }
    throw new Error(`小米云返回 HTTP ${resp.status}`)
  }

  let json: any
  try {
    json = JSON.parse(text)
  } catch {
    log.error(
      '[小爱控制] [小米云] 非 JSON 响应 uri=',
      uri,
      ' 响应体(前300字符)=',
      text.slice(0, 300)
    )
  }
  if (json.code !== 0) {
    log.warn(
      '[小爱控制] [小米云] 业务请求失败 uri=',
      uri,
      ' code=',
      json.code,
      ' message=',
      json.message
    )
  }
  return json
}

const miRequest = async (
  uri: string,
  data?: Record<string, string>,
  baseUrl?: string
): Promise<any> => {
  try {
    return await miRequestOnce(uri, data, baseUrl)
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    if (message !== '小米云返回 HTTP 401') throw error
    const refreshed = await refreshXiaomiCookie()
    if (!refreshed) throw error
    token = null
    log.info('[小爱控制] [小米云] CK 自动刷新成功，重建 token 后重试原请求 uri=', uri)
    try {
      return await miRequestOnce(uri, data, baseUrl)
    } catch (retryError: unknown) {
      const retryMessage = retryError instanceof Error ? retryError.message : String(retryError)
      if (retryMessage === '小米云返回 HTTP 401') {
        throw new Error('小米云返回 HTTP 401')
      }
      throw retryError
    }
  }
}

// 保留旧名别名避免破坏已有导入
const minaRequest = miRequest

export interface CloudDevice {
  did: string // 小米云的 deviceID（UUID）
  name: string
  hardware: string
}

const hardwareCache: Record<string, string> = {}

/** 获取小爱音箱设备列表（来自小米云）。 */
export const fetchCloudDevices = async (): Promise<CloudDevice[]> => {
  const r = await minaRequest('/admin/v2/device_list?master=0')
  const list = (r.data || []) as any[]
  const devices = list.map((d) => ({
    did: d.deviceID || '',
    name: d.name || d.alias || d.deviceID || '',
    hardware: d.hardware || '',
  }))
  devices.forEach((d) => {
    if (d.did) hardwareCache[d.did] = d.hardware
  })
  return devices
}

const ubus = (deviceId: string, method: string, path: string, message: any) =>
  minaRequest('/remote/ubus', {
    deviceId,
    message: JSON.stringify(message),
    method,
    path,
  })

const playMusicOnCloud = async (
  deviceId: string,
  url: string,
  audioId?: string,
  traceId?: string
) => {
  const playbackId = audioId || '1582971365183456177'
  if (traceId) emitXiaomiSeekTrace(traceId, 'player-play-music', `audioId=${playbackId} url=${url}`)
  const music = {
    payload: {
      audio_type: '',
      audio_items: [
        {
          item_id: {
            audio_id: playbackId,
            cp: { album_id: '-1', episode_index: 0, id: '355454500', name: 'xiaowei' },
          },
          stream: { url },
        },
      ],
      list_params: { listId: '-1', loadmore_offset: 0, origin: 'xiaowei', type: 'MUSIC' },
    },
    play_behavior: 'REPLACE_ALL',
  }
  return ubus(deviceId, 'player_play_music', 'mediaplayer', {
    startaudioid: playbackId,
    music: JSON.stringify(music),
  })
}

/** 在指定音箱播放某个音频直链。 */
export const playUrlOnCloud = async (
  deviceId: string,
  url: string,
  opts?: { skipRewrite?: boolean; forceNewSession?: boolean; traceId?: string }
): Promise<void> => {
  // 直链改写统一在 push 层完成（手机本地代理，带验证格式判定）。
  // 已是代理 URL（含 /proxy?url=）或调用方已定稿最终 URL（skipRewrite）时原样下发，
  // 避免二次改写把已验证可播的直链重新误判成 API 网关而中转。
  const finalUrl =
    !opts?.skipRewrite && !url.includes('/proxy?url=') ? await rewriteForSpeaker(url) : url
  if (!hardwareCache[deviceId]) {
    const devs = await fetchCloudDevices()
    devs.forEach((d) => {
      if (d.did) hardwareCache[d.did] = d.hardware
    })
  }
  const hw = hardwareCache[deviceId] || ''
  if (opts?.forceNewSession) {
    emitXiaomiSeekTrace(opts.traceId || 'no-trace', 'stop-old-session-start', `device=${deviceId}`)
    try {
      await stopCloud(deviceId)
      emitXiaomiSeekTrace(opts.traceId || 'no-trace', 'stop-old-session-complete', '成功')
    } catch (error: unknown) {
      emitXiaomiSeekTrace(
        opts.traceId || 'no-trace',
        'stop-old-session-warning',
        error instanceof Error ? error.message : String(error),
        'warn'
      )
    }
  }
  if (PLAY_MUSIC_HW.includes(hw)) {
    const audioId = opts?.forceNewSession
      ? `${Date.now()}${Math.floor(Math.random() * 1000000)
          .toString()
          .padStart(6, '0')}`
      : undefined
    await playMusicOnCloud(deviceId, finalUrl, audioId, opts?.traceId)
  } else {
    if (opts?.traceId) emitXiaomiSeekTrace(opts.traceId, 'player-play-url', `url=${finalUrl}`)
    await ubus(deviceId, 'player_play_url', 'mediaplayer', {
      url: finalUrl,
      type: 2,
      media: 'app_ios',
    })
  }
  if (opts?.traceId) emitXiaomiSeekTrace(opts.traceId, 'cloud-command-complete', `hw=${hw}`)
}

export const pauseCloud = (deviceId: string) => {
  log.info('[小爱控制] [小米云] 暂停/停止 deviceId=', deviceId)
  return ubus(deviceId, 'player_play_operation', 'mediaplayer', {
    action: 'pause',
    media: 'app_ios',
  })
}
export const stopCloud = (deviceId: string) => {
  log.info('[小爱控制] [小米云] 停止 deviceId=', deviceId)
  return ubus(deviceId, 'player_play_operation', 'mediaplayer', {
    action: 'stop',
    media: 'app_ios',
  })
}
export const playCloud = (deviceId: string) => {
  log.info('[小爱控制] [小米云] 继续播放 deviceId=', deviceId)
  return ubus(deviceId, 'player_play_operation', 'mediaplayer', {
    action: 'play',
    media: 'app_ios',
  })
}
export const setVolumeCloud = (deviceId: string, volume: number) => {
  log.info('[小爱控制] [小米云] 设置音量 deviceId=', deviceId, ' volume=', volume)
  return ubus(deviceId, 'player_set_volume', 'mediaplayer', { volume, media: 'app_ios' })
}

export interface CloudPlayerStatus {
  status: number
  volume: number
  /** 当前播放进度（秒），部分机型可能缺失 */
  position?: number
  /** 当前曲目总时长（秒），部分机型可能缺失 */
  duration?: number
}

const USERPROFILE_BASE = 'https://userprofile.mina.mi.com'

/** 对话记录条目 */
export interface ConversationRecord {
  time: number
  query: string
  answer?: string
  requestId?: string
}

/**
 * 获取已配置的设备 UUID（device_list 返回的 deviceID）。
 */
function getDeviceUuid(): string {
  return (settingState.setting['common.xiaomusic_did'] || '').trim()
}

/** 根据设备 DID 获取硬件型号，优先从缓存读取，无缓存则拉取设备列表。 */
export const getHardwareByDid = async (did: string): Promise<string> => {
  if (hardwareCache[did]) return hardwareCache[did]
  const devices = await fetchCloudDevices()
  const dev = devices.find((d) => d.did === did)
  return dev?.hardware ?? ''
}

/**
 * 轮询小爱音箱的对话记录。
 * 始终传 Date.now() 获取最新记录，limit=2 取最近 2 条。
 * 调用方自己对 rec.time / requestId 去重。
 */
export const fetchConversation = async (
  hardware: string,
  hasRetried = false
): Promise<ConversationRecord[]> => {
  const ts = Date.now()
  const uri = `/device_profile/v2/conversation?source=dialogu&hardware=${encodeURIComponent(hardware)}&timestamp=${ts}&limit=2`
  const requestId = 'app_ios_' + getRandom(30)
  const url = USERPROFILE_BASE + uri + '&requestId=' + requestId

  try {
    const t = await ensureToken()
    const deviceUuid = getDeviceUuid()
    const cookieParts: Record<string, string> = { userId: t.userId, serviceToken: t.serviceToken }
    if (deviceUuid) cookieParts.deviceId = deviceUuid
    for (const [key, value] of Object.entries(cookieParts)) {
      await CookieManager.set(USERPROFILE_BASE, { name: key, value }).catch(() => {})
    }

    const resp = await fetch(url, { method: 'GET', headers: { 'User-Agent': UA } })
    const text = await resp.text()
    if (!resp.ok) {
      log.warn('[小爱控制] [对话API] 请求失败 HTTP', resp.status, 'body=', text.slice(0, 300))
      if (resp.status === 401) {
        token = null
        try {
          await updateSetting({ 'common.xiaomi_service_token': '' })
        } catch {}
        if (!hasRetried) {
          const refreshed = await refreshXiaomiCookie()
          if (refreshed) {
            log.info('[小爱控制] [对话API] CK 自动刷新成功，重试对话请求')
            return fetchConversation(hardware, true)
          }
        }
        throw new Error('小米云返回 HTTP 401')
      }
      return []
    }

    let json: { data?: string | { records?: unknown[] } }
    try {
      json = JSON.parse(text) as { data?: string | { records?: unknown[] } }
    } catch {
      return []
    }
    if (!json.data) return []
    const data =
      typeof json.data === 'string' ? (JSON.parse(json.data) as { records?: unknown[] }) : json.data
    const records = Array.isArray(data.records) ? data.records : []
    return records.map((record) => {
      const rec = record && typeof record === 'object' ? (record as Record<string, unknown>) : {}
      const answers = Array.isArray(rec.answers) ? rec.answers : []
      const firstAnswer =
        answers[0] && typeof answers[0] === 'object' ? (answers[0] as Record<string, unknown>) : {}
      const tts =
        firstAnswer.tts && typeof firstAnswer.tts === 'object'
          ? (firstAnswer.tts as Record<string, unknown>)
          : {}
      return {
        time: typeof rec.time === 'number' ? rec.time : 0,
        query: typeof rec.query === 'string' ? rec.query : '',
        answer: typeof tts.text === 'string' ? tts.text : '',
        requestId: typeof rec.requestId === 'string' ? rec.requestId : '',
      }
    })
  } catch (err: unknown) {
    if (err instanceof Error && err.message === '小米云返回 HTTP 401') throw err
    log.warn('[小爱控制] [对话API] 请求异常:', err instanceof Error ? err.message : String(err))
    return []
  }
}

let getStatusCloudConsecutiveFails = 0
export const getStatusCloud = async (deviceId: string): Promise<CloudPlayerStatus | null> => {
  try {
    const r = await ubus(deviceId, 'player_get_play_status', 'mediaplayer', { media: 'app_ios' })
    getStatusCloudConsecutiveFails = 0
    const infoRaw = r?.data?.info ?? r?.info
    const info = typeof infoRaw === 'string' ? JSON.parse(infoRaw || '{}') : infoRaw || {}
    const detailRaw = info.play_song_detail ?? info.playSongDetail ?? info.detail ?? {}
    const detail = typeof detailRaw === 'string' ? JSON.parse(detailRaw || '{}') : detailRaw || {}
    const positionMs = Number(detail.position ?? info.position)
    const durationMs = Number(
      detail.duration ?? detail.duration_ms ?? info.duration ?? info.duration_ms
    )
    return {
      status: Number(info.status ?? 0),
      volume: Number(info.volume ?? 0),
      position: Number.isFinite(positionMs) ? Math.max(0, positionMs / 1000) : undefined,
      duration: Number.isFinite(durationMs) ? Math.max(0, durationMs / 1000) : undefined,
    }
  } catch (err) {
    getStatusCloudConsecutiveFails++
    if (getStatusCloudConsecutiveFails <= 2) {
      log.error('[小爱控制] [小米云] 获取播放状态失败', err)
    } else if (getStatusCloudConsecutiveFails === 3) {
      log.warn('[小爱控制] [小米云] 获取播放状态连续失败，后续错误将静默处理')
    }
    return null
  }
}

export const isGetStatusCloudFailing = (): boolean => getStatusCloudConsecutiveFails > 2
