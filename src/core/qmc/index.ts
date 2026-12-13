import { NativeModules } from 'react-native'

export const QMC_REF_PREFIX = 'qmc://stream/'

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
  registerCencStream?(
    url: string,
    cekHex: string,
    headers?: Record<string, string> | null
  ): Promise<string>
  probe?(
    url: string,
    ekey: string
  ): Promise<{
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

export const isQmcFormat = (format: string | undefined): boolean =>
  QMC_FORMATS.has(trimFormat(format))

export const isEncryptedAudio = (url: string | undefined, format?: string): boolean => {
  if (isQmcFormat(format)) return true
  return isQmcFormat(extensionOfUrl(url))
}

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

export const extractQmcMeta = (result: unknown): QmcMeta | null => {
  if (!result || typeof result !== 'object') return null
  const root = result as Record<string, any>
  const data =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, any>) : null
  const nested =
    data?.data && typeof data.data === 'object' ? (data.data as Record<string, any>) : null
  const extra = root.extra && typeof root.extra === 'object' ? root.extra : null
  const dataExtra = data?.extra && typeof data.extra === 'object' ? data.extra : null

  const url = pickString(root.url, data?.url, nested?.url) ?? ''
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

  return { ekey, format }
}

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

export const isQmcRelayUrl = (url: unknown): boolean =>
  typeof url === 'string' && /^http:\/\/127\.0\.0\.1:\d+\/qmc\//i.test(url)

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

export const resolvePlayableUrl = async (
  url: string,
  options?: { referer?: string; userAgent?: string }
): Promise<string> => {
  let ref = normalizeStoredUrl(url)
  if (!isQmcRef(ref)) {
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

export const toQmcRefIfNeeded = (result: {
  url: string
  ekey?: string
  format?: string
}): string => {
  if (isQmcRef(result.url)) return result.url
  const ekey = result.ekey ?? ekeyOfUrl(result.url)
  if (!ekey) return result.url
  const urlExt = extensionOfUrl(result.url)
  const format = isQmcFormat(urlExt) ? urlExt : trimFormat(result.format) || urlExt
  if (!isQmcFormat(format)) return result.url
  return buildQmcRef(result.url, ekey, format)
}

/**
 * 注册汽水 CENC 加密档的原生流式解密会话，返回本地代理播放 URL。
 * cekHex = 16 字节 AES key 的 32 位十六进制。
 * 若原生模块不可用（如 iOS），返回 null，调用方应回退到本地全量解密。
 */
export const registerCencStreamUrl = async (
  url: string,
  cekHex: string,
  headers?: Record<string, string> | null
): Promise<string | null> => {
  const module = getRelayModule()
  if (!module?.registerCencStream) return null
  try {
    const localUrl = await module.registerCencStream(url, cekHex, headers ?? null)
    return typeof localUrl === 'string' && localUrl.length > 0 ? localUrl : null
  } catch {
    return null
  }
}
