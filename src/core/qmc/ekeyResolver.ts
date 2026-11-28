import {
  buildQmcRef,
  extensionOfUrl,
  isEncryptedAudio,
  isQmcFormat,
  toQmcRefIfNeeded,
} from './index'
import { fetchTxEkey } from './txEkey'

export interface QmcEkeyResult {
  url: string
  ekey: string
}

interface QmcSourceContext {
  source?: string
  songmid?: string | number
  id?: string | number
  meta?: { songmid?: string | number; songId?: string | number; id?: string | number }
}

interface KuwoLinkResult extends QmcEkeyResult {
  format: string
}

const KUWO_SOURCE = 'kwplayerhd_ar_6.6.6.6_tianbao_T1A_qirui.apk'
const KUWO_API = 'http://nmobi.kuwo.cn/mobi.s'
const REQUEST_TIMEOUT_MS = 6000
const CACHE_TTL_MS = 10 * 60 * 1000

const KUWO_BR_CANDIDATES: Record<string, string[]> = {
  mgg: ['22000kmgg', '24000kmgg', '4000kflac'],
  mflac: ['20900kmflac', '20501kmflac', '20201kmflac', '23000kflac', '4000kflac'],
  flac: ['4000kflac', '23000kflac', '2000kflac'],
  mmp3: ['320kmp3', '128kmp3'],
}

const DEFAULT_KUWO_BR = ['20900kmflac', '22000kmgg']

const ekeyCache = new Map<string, { at: number; value: QmcEkeyResult | null }>()
const inflight = new Map<string, Promise<QmcEkeyResult | null>>()

const basenameOf = (url: string): string => {
  if (!url) return ''
  const queryIndex = url.indexOf('?')
  const path = queryIndex >= 0 ? url.substring(0, queryIndex) : url
  const slash = path.lastIndexOf('/')
  return slash >= 0 ? path.substring(slash + 1) : path
}

const trim = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([
    promise,
    new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), ms)
    }),
  ])

const fetchJson = async (url: string): Promise<Record<string, any> | null> => {
  try {
    const response = await withTimeout(
      fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': 'okhttp/4.9.0', Accept: 'application/json' },
      }),
      REQUEST_TIMEOUT_MS
    )
    if (!response || !response.ok) return null
    const json = await withTimeout(response.json(), REQUEST_TIMEOUT_MS)
    return json && typeof json === 'object' ? (json as Record<string, any>) : null
  } catch {
    return null
  }
}

const requestKuwoLink = async (rid: string, br: string): Promise<KuwoLinkResult | null> => {
  const url =
    `${KUWO_API}?f=web&user=0&source=${encodeURIComponent(KUWO_SOURCE)}` +
    `&type=convert_url_with_sign&rid=${encodeURIComponent(rid)}&br=${encodeURIComponent(br)}`
  const json = await fetchJson(url)
  const data = json?.data
  if (!data || typeof data !== 'object') return null
  const ekey = trim(data.ekey)
  const trackUrl = trim(data.url)
  if (!ekey || !trackUrl) return null
  return { url: trackUrl, ekey, format: trim(data.format).toLowerCase() }
}

export const fetchKuwoEkey = async (url: string, rid: string): Promise<QmcEkeyResult | null> => {
  const trackName = basenameOf(url)
  const ext = extensionOfUrl(url)
  const cacheKey = `kw|${rid}|${trackName || ext}`

  const cached = ekeyCache.get(cacheKey)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value

  const pending = inflight.get(cacheKey)
  if (pending) return pending

  const task = (async (): Promise<QmcEkeyResult | null> => {
    const candidates = KUWO_BR_CANDIDATES[ext] ?? DEFAULT_KUWO_BR
    const links = await Promise.all(candidates.map((br) => requestKuwoLink(rid, br)))

    let sameFormat: QmcEkeyResult | null = null
    for (const link of links) {
      if (!link) continue
      if (trackName && basenameOf(link.url) === trackName) {
        return { url, ekey: link.ekey }
      }
      if (!sameFormat && ext && link.format === ext) {
        sameFormat = { url: link.url, ekey: link.ekey }
      }
    }
    return sameFormat
  })()
    .then((value) => {
      ekeyCache.set(cacheKey, { at: Date.now(), value })
      return value
    })
    .catch(() => null)
    .finally(() => {
      inflight.delete(cacheKey)
    })

  inflight.set(cacheKey, task)
  return task
}

export const resolveQmcEkey = async (
  url: string,
  context?: QmcSourceContext
): Promise<QmcEkeyResult | null> => {
  if (!url) return null
  const raw =
    trim(context?.meta?.songmid) ||
    trim(context?.meta?.songId) ||
    trim(context?.meta?.id) ||
    trim(context?.songmid) ||
    trim(context?.id)
  if (!raw) return null

  if (context?.source === 'kw') {
    const rid = raw.replace(/^kw[_-]/i, '')
    if (!/^\d+$/.test(rid)) return null
    return fetchKuwoEkey(url, rid)
  }
  if (context?.source === 'tx') {
    const songmid = raw.replace(/^tx[_-]/i, '')
    if (!songmid) return null
    return fetchTxEkey(url, songmid)
  }
  return null
}

export const toQmcRefResolved = async (
  result: { url: string; ekey?: string; format?: string },
  context?: QmcSourceContext
): Promise<string> => {
  const direct = toQmcRefIfNeeded(result)
  if (direct !== result.url) return direct
  if (!result.url) return result.url

  const urlExt = extensionOfUrl(result.url)
  const format = isQmcFormat(urlExt) ? urlExt : trim(result.format).toLowerCase()
  if (!isEncryptedAudio(result.url, format)) return result.url

  const resolved = await resolveQmcEkey(result.url, context)
  if (!resolved) {
    console.warn(
      `[QMC] 加密地址缺少 ekey，自动补取失败 source=${context?.source ?? 'unknown'} ext=${format}`
    )
    return result.url
  }

  console.log(
    `[QMC] 已自动补取 ekey source=${context?.source ?? 'unknown'} ext=${format} replaced=${
      resolved.url !== result.url
    }`
  )
  return buildQmcRef(resolved.url, resolved.ekey, extensionOfUrl(resolved.url) || format)
}
