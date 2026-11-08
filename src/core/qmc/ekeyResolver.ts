import {
  buildQmcRef,
  extensionOfUrl,
  isEncryptedAudio,
  isQmcFormat,
  toQmcRefIfNeeded,
} from './index'
import { fetchTxEkey } from './txEkey'

/**
 * 第三方音源的「裸加密地址」补钥。
 *
 * lx-music 插件协议只要求 actions.musicUrl 返回一个字符串，
 * 大量插件（例如 ikun 音源）服务端其实已经拿到了 `ekey`，
 * 但脚本里只 `return body.url`，把 ekey 丢掉了。
 *
 * 于是 App 拿到的是 `xxx.mflac / xxx.mgg` 的密文地址，
 * 本地中继没有密钥，播出来全是噪声。
 *
 * 这里按音源补一次取址：
 * - 酷我：`nmobi.kuwo.cn/mobi.s?type=convert_url_with_sign`
 *   同一个 rid + 同一档 br 返回同一个文件名，用它给的 ekey 即可解密。
 * - QQ：`music.vkey.GetVkey` 的 `midurlinfo[].ekey`，需要 App 内已登录
 *   QQ 音乐（`common.tx_cookie`）；没登录就退回原地址（不阻断播放）。
 *
 * 只在「地址是 QMC 容器且没有 ekey」时才会发起网络请求。
 */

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

/** 按扩展名优先的 br 候选：先猜同一档，拿不到再降级比对文件名。 */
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

/**
 * 酷我：按 rid 反查 ekey。
 *
 * 关键在于文件名比对：同一首歌不同音质是不同密文、不同 ekey，
 * 只有 trackmedia 文件名完全一致时 ekey 才能用。
 * 比对失败时退而求其次，取同格式（mgg/mflac）的一档，连地址一起替换。
 */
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

/** 按音源补 ekey：酷我走 trackmedia 反查，QQ 走官方 vkey 接口（需登录态）。 */
export const resolveQmcEkey = async (
  url: string,
  context?: QmcSourceContext
): Promise<QmcEkeyResult | null> => {
  if (!url) return null
  // 与 toOldMusicInfo 同序：插件拿到的 songmid 就是这个值，
  // 两种必须一致，否则补回来的 ekey 对不上文件。
  const raw =
    trim(context?.meta?.songmid) ||
    trim(context?.meta?.songId) ||
    trim(context?.meta?.id) ||
    trim(context?.songmid) ||
    trim(context?.id)
  if (!raw) return null

  if (context?.source === 'kw') {
    const rid = raw.replace(/^kw[_-]/i, '')
    // 酷我 rid 是纯数字；拿到 hash / 其它平台的 id 时不要瞎请求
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

/**
 * `toQmcRefIfNeeded` 的异步版：没带 ekey 的加密地址会尝试按音源补取。
 *
 * 只有「地址确实是 mflac/mgg 且插件没给 ekey」才走网络，
 * 普通 mp3/flac 地址是同步返回的。
 */
export const toQmcRefResolved = async (
  result: { url: string; ekey?: string; format?: string },
  context?: QmcSourceContext
): Promise<string> => {
  const direct = toQmcRefIfNeeded(result)
  if (direct !== result.url) return direct
  if (!result.url) return result.url

  const urlExt = extensionOfUrl(result.url)
  // 插件声明的 format 不可信（常见把 mflac 写成 flac），地址后缀优先。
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
