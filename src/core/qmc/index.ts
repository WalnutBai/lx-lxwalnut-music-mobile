import { NativeModules } from 'react-native'

/**
 * QMC（QQ 音乐 / 酷我 mflac、mgg）本地流式解密。
 *
 * 设计要点：
 * 1. 加密地址只在内部以 `qmc://` 形式存在（稳定、可持久化、不含随机端口）。
 * 2. 真正交给播放器 / 下载器之前，统一换成 `http://127.0.0.1:<port>/qmc/...`。
 * 3. 原生层按 Range 边下边解，支持任意拖动；任何环节失败都退回原地址，不阻断播放链路。
 */

export const QMC_REF_PREFIX = 'qmc://stream/'

/** 认得的 QMC 加密容器（只列 QMCv2 / QMCv1 体系，ncm/kgm 等不在内）。 */
const QMC_FORMATS = new Set([
  'mflac',
  'mflac0',
  'mgg',
  'mgg0',
  'mgg1',
  'mmp3',
  'mmp4',
  'qmcflac',
  'qmcogg',
  'qmc0',
  'qmc2',
  'qmc3',
])

/** 加密容器 → 解密后的真实扩展名。 */
const REAL_EXTENSION: Record<string, string> = {
  mflac: 'flac',
  mflac0: 'flac',
  qmcflac: 'flac',
  mgg: 'ogg',
  mgg0: 'ogg',
  mgg1: 'ogg',
  qmcogg: 'ogg',
  mmp3: 'mp3',
  qmc0: 'mp3',
  qmc2: 'mp3',
  qmc3: 'mp3',
  mmp4: 'm4a',
}

const QMC_FORMAT_HINT = new Set([...QMC_FORMATS, ...Object.values(REAL_EXTENSION)])

export interface QmcMeta {
  ekey: string
  format: string
}

interface RelayModule {
  start(): Promise<number>
  stop(): Promise<boolean>
  getPort(): Promise<number>
  probe?(url: string, ekey: string): Promise<{
    ok: boolean
    size: number
    format: string
    headerHex: string
    headerAscii: string
  }>
}

const getRelayModule = (): RelayModule | null => {
  const module = (NativeModules as Record<string, unknown>).QmcRelay as RelayModule | undefined
  return module && typeof module.start === 'function' ? module : null
}

const trimFormat = (value: unknown): string => {
  if (typeof value !== 'string') return ''
  return value.trim().toLowerCase().replace(/^\./, '')
}

/** 从地址里猜扩展名；兼容酷我 `?format$mgg` 这种 `$` 分隔写法。 */
export const extensionOfUrl = (url: string | undefined): string => {
  if (!url) return ''
  const queryIndex = url.indexOf('?')
  const path = queryIndex >= 0 ? url.substring(0, queryIndex) : url
  const slash = path.lastIndexOf('/')
  const dot = path.lastIndexOf('.')
  if (dot > slash && dot < path.length - 1) {
    const ext = trimFormat(path.substring(dot + 1))
    if (/^[a-z0-9]{2,8}$/.test(ext)) return ext
  }
  if (queryIndex >= 0) {
    const query = url.substring(queryIndex + 1)
    for (const pair of query.split('&')) {
      const dollar = pair.indexOf('$')
      const eq = pair.indexOf('=')
      const split = dollar >= 0 ? dollar : eq
      if (split <= 0) continue
      const key = pair.substring(0, split).toLowerCase()
      if (key !== 'format' && key !== 'type') continue
      const value = trimFormat(pair.substring(split + 1))
      if (value) return value
    }
  }
  return ''
}

/** 判断某个格式/地址是否是 QMC 加密容器。 */
export const isQmcFormat = (format: string | undefined): boolean =>
  QMC_FORMATS.has(trimFormat(format))

export const isEncryptedAudio = (url: string | undefined, format?: string): boolean => {
  if (isQmcFormat(format)) return true
  return isQmcFormat(extensionOfUrl(url))
}

/** 加密容器解密后的真实扩展名。 */
export const realExtensionOf = (format: string | undefined): string => {
  const normalized = trimFormat(format)
  return REAL_EXTENSION[normalized] ?? (QMC_FORMAT_HINT.has(normalized) ? 'flac' : normalized)
}

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** 从 URL query 里取 ekey（大小写不敏感）。 */
export const ekeyOfUrl = (url: unknown): string | undefined => {
  if (typeof url !== 'string') return undefined
  const queryIndex = url.indexOf('?')
  if (queryIndex < 0) return undefined
  for (const pair of url.substring(queryIndex + 1).split('&')) {
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    if (pair.substring(0, eq).toLowerCase() !== 'ekey') continue
    const value = safeDecode(pair.substring(eq + 1)).trim()
    if (value.length >= 32) return value
  }
  return undefined
}

const pickString = (...values: unknown[]): string | undefined => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return undefined
}

/**
 * 从音源插件的返回值里提取 ekey / format。
 *
 * 兼容插件常见写法：
 * - `{ code, data: { url, ekey, format } }`（酷我接口原样返回）
 * - `{ url, ekey, format }`
 * - `{ url, extra: { ekey } }`
 * - ekey 只拼在 url query 上
 */
export const extractQmcMeta = (result: unknown): QmcMeta | null => {
  if (!result || typeof result !== 'object') return null
  const root = result as Record<string, any>
  const data = root.data && typeof root.data === 'object' ? (root.data as Record<string, any>) : null
  const nested =
    data?.data && typeof data.data === 'object' ? (data.data as Record<string, any>) : null
  const extra = root.extra && typeof root.extra === 'object' ? root.extra : null
  const dataExtra = data?.extra && typeof data.extra === 'object' ? data.extra : null

  const url =
    pickString(root.url, data?.url, nested?.url) ?? ''
  const ekey = pickString(
    root.ekey,
    root.eKey,
    data?.ekey,
    data?.eKey,
    nested?.ekey,
    nested?.eKey,
    extra?.ekey,
    extra?.eKey,
    dataExtra?.ekey,
    dataExtra?.eKey,
    ekeyOfUrl(root.url),
    ekeyOfUrl(data?.url),
    ekeyOfUrl(nested?.url)
  )
  if (!ekey || ekey.length < 32) return null

  const format =
    trimFormat(
      pickString(
        root.format,
        data?.format,
        nested?.format,
        extra?.format,
        dataExtra?.format,
        extensionOfUrl(url)
      ) ?? ''
    ) || extensionOfUrl(url)

  // 拿不到 format 时也把 ekey 带出去：调用方可能还能从别处补格式
  return { ekey, format }
}

/** 构造稳定的内部引用（可安全写入 URL 缓存）。 */
export const buildQmcRef = (url: string, ekey: string, format: string): string => {
  const realExt = realExtensionOf(format) || 'flac'
  const params = [
    `url=${encodeURIComponent(url)}`,
    `ekey=${encodeURIComponent(ekey)}`,
    `fmt=${encodeURIComponent(format)}`,
  ]
  return `${QMC_REF_PREFIX}${realExt}?${params.join('&')}`
}

export const isQmcRef = (url: unknown): boolean =>
  typeof url === 'string' && url.startsWith(QMC_REF_PREFIX)

/**
 * 是否是本机中继地址。
 * 这类地址只在本进程/本次运行内有效，出网校验、外部下载器、跨进程分享都不该拿它当真。
 */
export const isQmcRelayUrl = (url: unknown): boolean =>
  typeof url === 'string' && /^http:\/\/127\.0\.0\.1:\d+\/qmc\//i.test(url)

/** 不同音源回源时需要的 Referer；缺了它 QQ 的 CDN 会直接 403。 */
export const qmcRequestContextOf = (
  source: string | undefined
): { referer?: string; userAgent?: string } | undefined => {
  if (source === 'tx') return { referer: 'https://y.qq.com/' }
  if (source === 'kw') return { referer: 'https://www.kuwo.cn/' }
  return undefined
}

interface ParsedQmcRef {
  realExt: string
  url: string
  ekey: string
  format: string
}

const parseQmcRef = (ref: string): ParsedQmcRef | null => {
  if (!isQmcRef(ref)) return null
  const rest = ref.substring(QMC_REF_PREFIX.length)
  const queryIndex = rest.indexOf('?')
  if (queryIndex <= 0) return null
  const realExt = trimFormat(rest.substring(0, queryIndex)) || 'flac'
  const params: Record<string, string> = {}
  for (const pair of rest.substring(queryIndex + 1).split('&')) {
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    params[pair.substring(0, eq)] = safeDecode(pair.substring(eq + 1))
  }
  const url = params.url
  const ekey = params.ekey
  if (!url || !ekey) return null
  return { realExt, url, ekey, format: params.fmt || realExt }
}

let relayPromise: Promise<RelayModule | null> | null = null
let relayPort = -1

const startRelay = async (): Promise<RelayModule | null> => {
  const module = getRelayModule()
  if (!module) return null
  try {
    const port = await module.start()
    if (typeof port === 'number' && port > 0) {
      relayPort = port
      return module
    }
  } catch (error) {
    console.warn('[QMC] 本地解密服务启动失败:', error)
  }
  relayPort = -1
  return null
}

/** 懒启动本地服务；并发调用共用同一个 Promise。 */
export const ensureRelay = (): Promise<RelayModule | null> => {
  if (!relayPromise) {
    relayPromise = startRelay().then((module) => {
      if (!module) relayPromise = null
      return module
    })
  }
  return relayPromise
}

export const getRelayPort = (): number => relayPort

/**
 * 把内部引用 / 加密地址转成播放器（ExoPlayer）与下载器能直接用的本地地址。
 * 非加密地址原样返回，不会启动服务、不会产生额外开销。
 */
export const resolvePlayableUrl = async (
  url: string,
  options?: { referer?: string; userAgent?: string }
): Promise<string> => {
  let ref = normalizeStoredUrl(url)
  if (!isQmcRef(ref)) {
    // 兜底：调用方直接给了一个带 ekey 的加密地址（例如旧缓存、插件直连）
    const meta = extractQmcMeta({ url })
    if (!meta || !isEncryptedAudio(url, meta.format)) return url
    ref = buildQmcRef(url, meta.ekey, meta.format)
  }

  const parsed = parseQmcRef(ref)
  if (!parsed) return url

  const module = await ensureRelay()
  if (!module || relayPort <= 0) {
    console.warn('[QMC] 原生解密模块不可用，退回原始地址')
    return parsed.url
  }

  const params = [
    `url=${encodeURIComponent(parsed.url)}`,
    `ekey=${encodeURIComponent(parsed.ekey)}`,
    `fmt=${encodeURIComponent(parsed.format)}`,
  ]
  if (options?.referer) params.push(`referer=${encodeURIComponent(options.referer)}`)
  if (options?.userAgent) params.push(`ua=${encodeURIComponent(options.userAgent)}`)

  return `http://127.0.0.1:${relayPort}/qmc/audio.${parsed.realExt}?${params.join('&')}`
}

/**
 * 把本地中继地址还原成内部引用。
 * 用于旧版本缓存里残留的 `http://127.0.0.1:*` 地址，避免端口变化后彻底失效。
 */
export const normalizeStoredUrl = (url: string): string => {
  if (!url) return url
  if (isQmcRef(url)) return url
  if (!/^http:\/\/127\.0\.0\.1:\d+\/qmc\//i.test(url)) return url
  const queryIndex = url.indexOf('?')
  if (queryIndex < 0) return url
  const path = url.substring(0, queryIndex)
  const ext = path.substring(path.lastIndexOf('.') + 1) || 'flac'
  const params: Record<string, string> = {}
  for (const pair of url.substring(queryIndex + 1).split('&')) {
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    params[pair.substring(0, eq)] = safeDecode(pair.substring(eq + 1))
  }
  if (!params.url || !params.ekey) return url
  return buildQmcRef(params.url, params.ekey, params.fmt || ext)
}

/** 让插件返回值先变成一个稳定的内部引用；不需要解密时返回原地址。 */
export const toQmcRefIfNeeded = (result: {
  url: string
  ekey?: string
  format?: string
}): string => {
  if (isQmcRef(result.url)) return result.url
  const ekey = result.ekey ?? ekeyOfUrl(result.url)
  if (!ekey) return result.url
  const urlExt = extensionOfUrl(result.url)
  // 插件给的 format 不总是可信：有的插件把 mflac 一律写成 flac。
  // 地址后缀是加密容器时以地址为准，否则会漏掉解密、直接把密文交给播放器。
  const format = isQmcFormat(urlExt) ? urlExt : trimFormat(result.format) || urlExt
  if (!isQmcFormat(format)) return result.url
  return buildQmcRef(result.url, ekey, format)
}
