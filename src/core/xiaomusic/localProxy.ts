import {
  activateProxySession,
  getWIFIIPV4Address,
  registerProxyToken,
  startProxyServer,
  stopProxyServer,
} from '@/utils/nativeModules/utils'
import { log } from '@/utils/log'
import { emitXiaomiSeekTrace } from '@/core/xiaomusic/seekLog'

const PROXY_PORT = 18765

const SPEAKER_CDN_DOMAINS = ['music.126.net', 'kugou.com', 'kuwo.cn']
const PROXY_DOMAINS = ['qqmusic', 'mcp.nianxinxz.com']

let started = false
let localIp = ''
let localPort = 0
let startPromise: Promise<boolean> | null = null

export const isProxyNeeded = (url: string): boolean => {
  if (!url) return false
  if (PROXY_DOMAINS.some((d) => url.includes(d))) return true
  if (SPEAKER_CDN_DOMAINS.some((d) => url.includes(d))) return false
  const path = url.split('?')[0]
  return !/\.(mp3|flac|ogg|aac|m4a|wav|opus|wma)$/i.test(path)
}

const probeProxy = async (ip: string, port: number): Promise<boolean> => {
  try {
    const r = await fetch(`http://${ip}:${port}/__health`, { method: 'GET' })
    return r.status === 200
  } catch {
    return false
  }
}

const doStart = async (): Promise<boolean> => {
  try {
    const ip = await getWIFIIPV4Address()
    if (!ip || ip === '0.0.0.0') {
      log.error(`XIAOAI proxy_start_failed stage=get_wifi_ip reason=network`)
      return false
    }
    if (/^(10\.0\.2\.|127\.)/.test(ip)) {
      log.warn(`XIAOAI proxy_unreachable ip=${ip} reason=emulator_or_loopback action=keep_but_speaker_cannot_reach`)
    }
    try {
      const port = await startProxyServer(PROXY_PORT)
      started = true
      localIp = ip
      localPort = port
      return true
    } catch (e: any) {
      const msg = String(e?.message || e?.code || '')
      if (msg.includes('EADDRINUSE') || msg.includes('Address already in use')) {
        const alive = await probeProxy(ip, PROXY_PORT)
        if (alive) {
          started = true
          localIp = ip
          localPort = PROXY_PORT
          log.info(`XIAOAI proxy_reused port=${PROXY_PORT} reason=conflict action=reuse`)
          return true
        }
        log.error(`XIAOAI proxy_start_failed port=${PROXY_PORT} stage=bind reason=conflict`)
        return false
      }
      log.error(`XIAOAI proxy_start_failed port=${PROXY_PORT} stage=bind reason=${msg || 'unknown'}`)
      return false
    }
  } catch {
    return false
  }
}

export const ensureProxyStarted = async (): Promise<boolean> => {
  if (started && localPort > 0) return true
  if (startPromise) return startPromise
  startPromise = doStart()
  try {
    return await startPromise
  } finally {
    startPromise = null
  }
}

const makeRelayToken = (): string => {
  let token = ''
  for (let i = 0; i < 4; i++) {
    token += Math.floor(Math.random() * 0x100000000)
      .toString(16)
      .padStart(8, '0')
  }
  return token
}

export const buildProxyUrl = async (
  realUrl: string,
  offsetSeconds = 0,
  durationSeconds = 0,
  traceId = ''
): Promise<string> => {
  const token = makeRelayToken()
  if (await registerProxyToken(token, realUrl, offsetSeconds, durationSeconds)) {
    return `http://${localIp}:${localPort}/s/${token}`
  }
  log.warn(`XIAOAI proxy_token_unsupported action=fallback_legacy_url trace=${traceId || '-'}`)
  const sessionPath = traceId
    ? `/proxy/${encodeURIComponent(traceId)}/${encodeURIComponent(String(offsetSeconds))}/${encodeURIComponent(String(durationSeconds))}`
    : '/proxy'
  const query = `url=${encodeURIComponent(realUrl)}`
  return `http://${localIp}:${localPort}${sessionPath}?${query}`
}

export const probeRelayUrl = async (
  relayUrl: string,
  timeout = 5000
): Promise<{ ok: boolean; status: number; detail: string }> => {
  if (!relayUrl) return { ok: false, status: 0, detail: 'empty-url' }
  if (!started || localPort <= 0) return { ok: false, status: 0, detail: 'proxy-not-started' }
  const localUrl = relayUrl.replace(/^http:\/\/[^/]+/i, `http://127.0.0.1:${localPort}`)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const resp = await fetch(localUrl, {
      method: 'GET',
      headers: { Range: 'bytes=0-1023' },
      signal: ctrl.signal,
    })
    const contentType = resp.headers.get('content-type') || '?'
    const contentLength = resp.headers.get('content-length') || '?'
    const detail = `status=${resp.status} ct=${contentType} len=${contentLength}`
    if (resp.status === 206) {
      await resp.text().catch(() => {})
      return { ok: true, status: resp.status, detail }
    }
    return { ok: resp.status === 200, status: resp.status, detail }
  } catch (error: unknown) {
    return {
      ok: false,
      status: 0,
      detail: error instanceof Error ? error.message : String(error),
    }
  } finally {
    clearTimeout(timer)
  }
}

export const rewriteForSpeakerAt = async (
  url: string,
  offsetSeconds: number,
  durationSeconds: number,
  traceId: string,
  opts?: { forceProxy?: boolean }
): Promise<string> => {
  emitXiaomiSeekTrace(
    traceId,
    'relay-prepare',
    `target=${offsetSeconds}s duration=${durationSeconds}s`
  )
  const target = opts?.forceProxy ? url : await resolveRedirectUrl(url)
  emitXiaomiSeekTrace(traceId, 'redirect-resolved', `changed=${target !== url} url=${target}`)
  if (!(offsetSeconds > 0) || !(durationSeconds > 0)) return rewriteForSpeaker(target, opts)
  if (!(await ensureProxyStarted())) throw new Error('手机音频中继启动失败，无法拖动播放')
  const closedStreams = await activateProxySession(traceId, true)
  emitXiaomiSeekTrace(traceId, 'proxy-session-activated', `closedOldStreams=${closedStreams}`)
  const relayUrl = await buildProxyUrl(target, offsetSeconds, durationSeconds, traceId)
  emitXiaomiSeekTrace(traceId, 'relay-url-created', `relay=${relayUrl}`)
  return relayUrl
}

const resolveRedirectOnce = async (url: string, method: 'HEAD' | 'GET'): Promise<string | null> => {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 8000)
    try {
      const resp = await fetch(url, {
        method,
        headers:
          method === 'GET'
            ? { 'User-Agent': 'Mozilla/5.0', Range: 'bytes=0-0' }
            : { 'User-Agent': 'Mozilla/5.0' },
        signal: ctrl.signal,
        redirect: 'follow',
      })
      const finalUrl = resp.url || ''
      if (/^https?:\/\//i.test(finalUrl) && finalUrl !== url) return finalUrl
      return url
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return null
  }
}

const resolveRedirectUrl = async (url: string): Promise<string> => {
  if (!/^https?:\/\//i.test(url)) return url
  const head = await resolveRedirectOnce(url, 'HEAD')
  if (head !== null) return head
  const get = await resolveRedirectOnce(url, 'GET')
  if (get !== null) return get
  log.warn(`XIAOAI redirect_resolve_failed url=${url} reason=network action=use_original`)
  return url
}

export const rewriteForSpeaker = async (
  url: string,
  opts?: { forceProxy?: boolean }
): Promise<string> => {
  if (opts?.forceProxy) {
    if (!(await ensureProxyStarted())) {
      log.warn(`XIAOAI proxy_fallback reason=unavailable url_kind=plugin action=use_direct_url`)
      return url
    }
    await activateProxySession('')
    return buildProxyUrl(url)
  }
  const target = await resolveRedirectUrl(url)
  if (!isProxyNeeded(target)) return target
  if (!(await ensureProxyStarted())) {
    log.warn(`XIAOAI proxy_fallback reason=unavailable action=use_direct_url`)
    return target
  }
  const closedStreams = await activateProxySession('')
  return buildProxyUrl(target)
}

export const stopProxy = async (): Promise<void> => {
  if (!started) return
  try {
    await stopProxyServer()
  } catch (e) {
    // ignore
  }
  started = false
  localPort = 0
  localIp = ''
}
