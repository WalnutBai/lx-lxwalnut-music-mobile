import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { log } from '@/utils/log'
import CookieManager from '@react-native-cookies/cookies'
import { rewriteForSpeaker } from './localProxy'
import { refreshXiaomiCookie } from './xiaomiCookieRefresh'

import { emitXiaomiSeekTrace } from '@/core/xiaomusic/seekLog'

const MINA_BASE = 'https://api2.mina.mi.com'
const UA =
  'MiHome/6.0.103 (com.xiaomi.mihome; build:6.0.103.1; iOS 14.4.0) Alamofire/6.0.103 MICO/iOSApp/appStore/6.0.103'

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

export class XiaomiNotLoggedInError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'XiaomiNotLoggedInError'
  }
}

let token: XiaomiToken | null = null
let lastMissingServiceTokenCookie = ''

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
      const st = (cookies as any)?.serviceToken?.value
      if (st) {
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
      log.warn(`XIAOAI cookie_read_failed url=${url} reason=${e instanceof Error ? e.message : String(e)} action=try_next`)
    }
  }
  if (fallback) {
    log.warn(`XIAOAI service_token_fallback reason=not_found action=use_passport_token`)
  }
  return fallback
}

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
  let serviceToken = settingToken || storeToken
  if (serviceToken.includes('%')) {
    try {
      serviceToken = decodeURIComponent(serviceToken)
    } catch {}
  }
  if (!userId) {
    if (lastMissingServiceTokenCookie !== cookie) {
      lastMissingServiceTokenCookie = cookie
      log.error(`XIAOAI login_aborted stage=parse_cookie reason=invalid_param`)
    }
    throw new XiaomiNotLoggedInError('Cookie 缺少 userId，请重新登录小米账号')
  }
  if (!serviceToken) {
    if (lastMissingServiceTokenCookie !== cookie) {
      lastMissingServiceTokenCookie = cookie
      log.error(`XIAOAI login_aborted stage=read_service_token reason=not_found action=relogin_required`)
    }
    throw new XiaomiNotLoggedInError(
      '尚未获取 serviceToken，请重新登录小米账号（登录成功后会自动获取）'
    )
  }
  lastMissingServiceTokenCookie = ''
  const deviceId = genDeviceId()
  token = { userId, serviceToken, deviceId }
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
      `XIAOAI request_failed method=${data ? 'POST' : 'GET'} url=${url} status=${resp.status} stage=api_request reason=http_status_${resp.status >= 500 ? '5xx' : '4xx'} response="${text.slice(0, 300)}"`
    )
    if (resp.status === 401) {
      token = null
      try {
        await updateSetting({ 'common.xiaomi_service_token': '' })
      } catch {}
      log.warn(`XIAOAI token_rejected status=401 reason=cookie_expired action=refresh_cookie`)
    }
    throw new Error(`小米云返回 HTTP ${resp.status}`)
  }

  let json: any
  try {
    json = JSON.parse(text)
  } catch {
    log.error(
      `XIAOAI response_parse_failed url=${url} stage=parse_json reason=parse_failed response="${text.slice(0, 300)}"`
    )
  }
  if (json.code !== 0) {
    log.warn(
      `XIAOAI business_code_error url=${url} code=${json.code} reason=unknown action=propagate`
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
    log.info(`XIAOAI request_retried url=${uri} reason=cookie_expired`)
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

const minaRequest = miRequest

export interface CloudDevice {
  did: string
  name: string
  hardware: string
}

const hardwareCache: Record<string, string> = {}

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

export const playUrlOnCloud = async (
  deviceId: string,
  url: string,
  opts?: { skipRewrite?: boolean; forceNewSession?: boolean; traceId?: string }
): Promise<void> => {
  const alreadyRelayed = url.includes('/proxy?url=') || /\/s\/[0-9a-f]{16,}/.test(url)
  const finalUrl =
    !opts?.skipRewrite && !alreadyRelayed ? await rewriteForSpeaker(url) : url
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
  return ubus(deviceId, 'player_play_operation', 'mediaplayer', {
    action: 'pause',
    media: 'app_ios',
  })
}
export const stopCloud = (deviceId: string) => {
  return ubus(deviceId, 'player_play_operation', 'mediaplayer', {
    action: 'stop',
    media: 'app_ios',
  })
}
export const playCloud = (deviceId: string) => {
  return ubus(deviceId, 'player_play_operation', 'mediaplayer', {
    action: 'play',
    media: 'app_ios',
  })
}
export const setVolumeCloud = (deviceId: string, volume: number) => {
  return ubus(deviceId, 'player_set_volume', 'mediaplayer', { volume, media: 'app_ios' })
}

export interface CloudPlayerStatus {
  status: number
  volume: number
  position?: number
  duration?: number
}

const USERPROFILE_BASE = 'https://userprofile.mina.mi.com'

export interface ConversationRecord {
  time: number
  query: string
  answer?: string
  requestId?: string
}

function getDeviceUuid(): string {
  return (settingState.setting['common.xiaomusic_did'] || '').trim()
}

export const getHardwareByDid = async (did: string): Promise<string> => {
  if (hardwareCache[did]) return hardwareCache[did]
  const devices = await fetchCloudDevices()
  const dev = devices.find((d) => d.did === did)
  return dev?.hardware ?? ''
}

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
      log.warn(
        `XIAOAI request_failed url=${url} status=${resp.status} stage=fetch_conversation reason=http_status_${resp.status >= 500 ? '5xx' : '4xx'} action=${resp.status === 401 ? 'refresh_cookie' : 'skip'}`
      )
      if (resp.status === 401) {
        token = null
        try {
          await updateSetting({ 'common.xiaomi_service_token': '' })
        } catch {}
        if (!hasRetried) {
          const refreshed = await refreshXiaomiCookie()
          if (refreshed) {
            log.info(`XIAOAI request_retried url=${url} reason=cookie_expired`)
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
    log.warn(
      `XIAOAI request_failed url=${url} stage=fetch_conversation reason=${err instanceof Error ? err.message : String(err)} action=skip`
    )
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
      log.error(
        `XIAOAI status_query_failed device=${deviceId} stage=cloud_command reason=${err instanceof Error ? err.message : String(err)}`
      )
    } else if (getStatusCloudConsecutiveFails === 3) {
      log.warn(`XIAOAI status_query_degraded reason=unknown action=silence_errors`)
    }
    return null
  }
}

export const isGetStatusCloudFailing = (): boolean => getStatusCloudConsecutiveFails > 2
