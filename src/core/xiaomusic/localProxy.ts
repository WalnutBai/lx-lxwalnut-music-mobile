import {
  activateProxySession,
  getWIFIIPV4Address,
  startProxyServer,
  stopProxyServer,
} from '@/utils/nativeModules/utils'
import { log } from '@/utils/log'
import { emitXiaomiSeekTrace } from '@/core/xiaomusic/seekLog'

// 本地代理监听端口（需与原生 UtilsModule.startProxyServer 约定一致）
const PROXY_PORT = 18765

// 音箱可以直接拉取的 CDN（网易云、酷狗等），不中转。
// 其余 URL（QQ 音乐 vkey 防盗链、自定义 API 源如 metingapi 网关等）一律走手机本地代理。
const SPEAKER_CDN_DOMAINS = ['music.126.net', 'kugou.com', 'kuwo.cn']
const PROXY_DOMAINS = ['qqmusic', 'mcp.nianxinxz.com']

let started = false
let localIp = ''
let localPort = 0
let startPromise: Promise<boolean> | null = null

/** 判断某个直链是否需要走本地代理中转。 */
export const isProxyNeeded = (url: string): boolean => {
  if (!url) return false
  // 1) 显式防盗链域名（QQ vkey 等）：音箱直拉会被拒绝，必须手机中转
  if (PROXY_DOMAINS.some((d) => url.includes(d))) return true
  // 2) 已知音箱可直接拉取的 CDN：绝不中转
  if (SPEAKER_CDN_DOMAINS.some((d) => url.includes(d))) return false
  // 3) 没有音频扩展名的 URL 大概率是 API 网关 / 签名跳转（如 metingapi 的 ?type=url 网关、
  //    自定义 API 源的 *.php 直链）：音箱无法自行完成鉴权/跳转，必须经手机中转
  //    注意：不能用「App 内验证通过」当免代理依据 —— validateAudioUrl 的 fetch 会自动跟随
  //    302 拿到真实音频并判定可播，但音箱自己跟随跳转会因 IP/签名绑定而失败。
  const path = url.split('?')[0]
  return !/\.(mp3|flac|ogg|aac|m4a|wav|opus|wma)$/i.test(path)
}

/** 探测本地代理是否仍在监听（EADDRINUSE 时用来判断端口是否其实已被我们的代理占用）。 */
const probeProxy = async (ip: string, port: number): Promise<boolean> => {
  try {
    const r = await fetch(`http://${ip}:${port}/__health`, { method: 'GET' })
    return r.status === 200
  } catch {
    return false
  }
}

/** 实际启动逻辑（拿 WiFi IP + 起 server），并发安全、对 EADDRINUSE 做复用兜底。 */
const doStart = async (): Promise<boolean> => {
  try {
    const ip = await getWIFIIPV4Address()
    if (!ip || ip === '0.0.0.0') {
      log.error('[本地代理] 获取 WiFi IP 失败（未在 WiFi 网络或权限不足），无法中转 QQ 直链')
      return false
    }
    try {
      const port = await startProxyServer(PROXY_PORT)
      started = true
      localIp = ip
      localPort = port
      log.info('[本地代理] 代理已启动 IP=', ip, ' port=', port)
      return true
    } catch (e: any) {
      const msg = String(e?.message || e?.code || '')
      // 端口被占用：可能是上一次本就启动成功、或热重载后原生代理仍在。探测是否真有我们的代理在听。
      if (msg.includes('EADDRINUSE') || msg.includes('Address already in use')) {
        const alive = await probeProxy(ip, PROXY_PORT)
        if (alive) {
          started = true
          localIp = ip
          localPort = PROXY_PORT
          log.info(
            '[本地代理] 端口已被占用，但探测到本地代理仍在运行，复用（port=',
            PROXY_PORT,
            '）'
          )
          return true
        }
        log.error('[本地代理] 端口被占用且探测无响应，无法中转 QQ 直链')
        return false
      }
      log.error('[本地代理] 启动失败', e)
      return false
    }
  } catch {
    return false
  }
}

/** 惰性启动本地代理（拿 WiFi IP + 起 server），幂等、并发安全。返回是否成功。 */
export const ensureProxyStarted = async (): Promise<boolean> => {
  if (started && localPort > 0) return true
  if (startPromise) return startPromise // 并发调用共享同一次启动，避免竞态重复 bind
  startPromise = doStart()
  try {
    return await startPromise
  } finally {
    startPromise = null
  }
}

/** 把真实直链包装成本地代理 URL，供音箱拉取。 */
export const buildProxyUrl = (
  realUrl: string,
  offsetSeconds = 0,
  durationSeconds = 0,
  traceId = ''
): string => {
  const sessionPath = traceId
    ? `/proxy/${encodeURIComponent(traceId)}/${encodeURIComponent(String(offsetSeconds))}/${encodeURIComponent(String(durationSeconds))}`
    : '/proxy'
  const query = `url=${encodeURIComponent(realUrl)}`
  return `http://${localIp}:${localPort}${sessionPath}?${query}`
}

/** 定位播放必须走手机中继，由原生代理把目标秒数映射到 MP3 帧字节偏移。 */
export const rewriteForSpeakerAt = async (
  url: string,
  offsetSeconds: number,
  durationSeconds: number,
  traceId: string
): Promise<string> => {
  emitXiaomiSeekTrace(
    traceId,
    'relay-prepare',
    `target=${offsetSeconds}s duration=${durationSeconds}s`
  )
  const target = await resolveRedirectUrl(url)
  emitXiaomiSeekTrace(traceId, 'redirect-resolved', `changed=${target !== url} url=${target}`)
  if (!(offsetSeconds > 0) || !(durationSeconds > 0)) return rewriteForSpeaker(target)
  if (!(await ensureProxyStarted())) throw new Error('手机音频中继启动失败，无法拖动播放')
  const closedStreams = await activateProxySession(traceId, true)
  emitXiaomiSeekTrace(traceId, 'proxy-session-activated', `closedOldStreams=${closedStreams}`)
  const relayUrl = buildProxyUrl(target, offsetSeconds, durationSeconds, traceId)
  emitXiaomiSeekTrace(traceId, 'relay-url-created', `relay=${relayUrl}`)
  return relayUrl
}

/**
 * 用 RN fetch 跟随跳转并返回最终直链。
 * 手机原生代理的 HttpURLConnection 不跟随 HTTP→HTTPS 跳转（如 175.27.166.236 的
 * *.php 网关 302 → https CDN），而 RN fetch 会自动跟随，因此推送前先在此解析，
 * 让 isProxyNeeded 基于真实 CDN 域名判定（music.126.net / kuwo.cn 可直接拉取）。
 */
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

/** 解析 302 跳转得到最终 CDN 直链；HEAD 失败时退回 GET，仍失败则原样返回。 */
const resolveRedirectUrl = async (url: string): Promise<string> => {
  if (!/^https?:\/\//i.test(url)) return url
  const head = await resolveRedirectOnce(url, 'HEAD')
  if (head !== null) return head
  const get = await resolveRedirectOnce(url, 'GET')
  if (get !== null) return get
  log.warn('[本地代理] 解析跳转失败，使用原始 URL')
  return url
}

/**
 * 若直链需中转则改写为本地代理 URL，否则原样返回。
 * 这是推歌给音箱前的「最后一公里」处理：wy/kg 直连，tx 走手机中转。
 */
export const rewriteForSpeaker = async (url: string): Promise<string> => {
  const target = await resolveRedirectUrl(url)
  if (target !== url) log.info(`[本地代理] 解析跳转: ${url} -> ${target}`)
  if (!isProxyNeeded(target)) return target
  if (!(await ensureProxyStarted())) {
    log.warn('[本地代理] 中转不可用，退回解析后的直链（防盗链源可能无法播放）')
    return target
  }
  // 普通播放不参与 seek 会话校验；清空旧 seek 会话后使用兼容的 /proxy URL。
  const closedStreams = await activateProxySession('')
  log.info(`[本地代理] 普通播放会话已激活 closedOldStreams=${closedStreams}`)
  return buildProxyUrl(target)
}

/** 停止本地代理（App 退出/退后台时调用）。 */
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
  log.info('[本地代理] 代理已停止')
}
