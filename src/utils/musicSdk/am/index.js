import { httpFetch } from '../../request'
import { formatPlayTime } from '../../index'
import he from 'he'
import { simplify } from '@/utils/simplify-chinese-main'
import { resolveUserApiAdapter } from '@/core/userApi'
import { getLinglanAmPlayUrl, LINGLAN_AM_QUALITYS } from '@/core/linglanApi'
import { getAmStorefront, getBuiltinAmTtml, isBuiltinAmEnabled } from '@/core/amBuiltin'
import { searchLog } from '@/utils/log'

const log = searchLog

/**
 * Apple Music（am）。
 *
 * 搜索/封面/歌词是内置的（amp-api / 第三方歌词），不需要插件。
 * 取流优先走内置的聆澜 API（用户自行配置 API Key）；未配置或失败时
 * 回退到支持 am 的 user_api 插件。
 */
const EMPTY_LYRIC = { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
const DEFAULT_QUALITYS = [...LINGLAN_AM_QUALITYS]
const DEFAULT_LIMIT = 30

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36'
// 搜索默认走中国区；拿不到结果时再退美国区
// 搜索地区由「长按 Apple Music 芯片」切换，默认 cn

let developerToken = ''
let developerTokenExp = 0
let tokenPromise = null

const base64UrlDecode = (value) => {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  return Buffer.from(padded, 'base64').toString('utf8')
}

const parseJwt = (token) => {
  const parts = String(token || '').split('.')
  if (parts.length !== 3) return null
  try {
    return {
      token,
      header: JSON.parse(base64UrlDecode(parts[0])),
      payload: JSON.parse(base64UrlDecode(parts[1])),
    }
  } catch {
    return null
  }
}

const isWebPlayToken = (jwt) => {
  if (!jwt?.payload) return false
  const now = Math.floor(Date.now() / 1000)
  return (
    jwt.payload.iss === 'AMPWebPlay' && typeof jwt.payload.exp === 'number' && jwt.payload.exp > now
  )
}

const fetchText = async (url, headers) => {
  const { body, statusCode } = await httpFetch(url, {
    headers,
    timeout: 20000,
  }).promise
  if (statusCode < 200 || statusCode >= 300) throw new Error(`Apple 请求失败(${statusCode})`)
  return typeof body === 'string' ? body : JSON.stringify(body)
}

/**
 * Web 端 developer token 藏在 storefront 的 browse 页 index js 里（iss=AMPWebPlay）。
 * amp-api 的搜索只需要这个 token，不需要用户登录。
 */
const getDeveloperToken = async (storefront) => {
  if (developerToken && developerTokenExp > Date.now() + 60000) return developerToken
  if (tokenPromise) return tokenPromise

  tokenPromise = (async () => {
    const html = await fetchText(`https://music.apple.com/${storefront}/browse`, {
      'User-Agent': WEB_UA,
      Accept: 'text/html,application/javascript,*/*',
    })
    const matched = /<script\b[^>]*\bsrc=["'](\/assets\/index[^"'\s?#]+\.js)["']/i.exec(html)
    if (!matched) throw new Error('Apple browse 页未找到 index js')
    const js = await fetchText(`https://music.apple.com${matched[1]}`, {
      'User-Agent': WEB_UA,
      Accept: 'text/html,application/javascript,*/*',
    })
    const tokens = js.match(/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) ?? []
    let best = null
    for (const token of tokens) {
      const jwt = parseJwt(token)
      if (!isWebPlayToken(jwt)) continue
      if (!best || jwt.payload.exp > best.payload.exp) best = jwt
    }
    if (!best) throw new Error('Apple developer token 未找到')
    developerToken = best.token
    developerTokenExp = best.payload.exp * 1000
    log.info(`am_token_ok storefront=${storefront} exp=${best.payload.exp}`)
    return developerToken
  })().finally(() => {
    tokenPromise = null
  })
  return tokenPromise
}

const appleGet = async (url, storefront) => {
  const token = await getDeveloperToken(storefront)
  const body = await fetchText(url, {
    Authorization: `Bearer ${token}`,
    Origin: 'https://music.apple.com',
    Referer: 'https://music.apple.com/',
    'User-Agent': WEB_UA,
    'x-apple-client-version': '2646.9.0-external',
    Accept: 'application/json, text/plain, */*',
  })
  return JSON.parse(body)
}

const artworkUrl = (artwork, size = 1000) => {
  if (!artwork?.url) return ''
  return String(artwork.url)
    .replace('{w}', String(size))
    .replace('{h}', String(size))
    .replace('{f}', 'jpg')
}

const mapAppleSong = (song) => {
  const attrs = song?.attributes ?? {}
  const duration = Number(attrs.durationInMillis)
  return {
    id: String(song.id ?? ''),
    songmid: String(song.id ?? ''),
    name: String(attrs.name ?? ''),
    singer: String(attrs.artistName ?? ''),
    albumName: String(attrs.albumName ?? ''),
    duration: Number.isFinite(duration) ? duration : 0,
    img: artworkUrl(attrs.artwork),
    qualitys: DEFAULT_QUALITYS,
  }
}

const mapItunesSong = (row) => ({
  songmid: String(row.trackId ?? ''),
  id: String(row.trackId ?? ''),
  name: simplify(String(row.trackName ?? '')),
  singer: simplify(String(row.artistName ?? '')),
  albumName: simplify(String(row.collectionName ?? '')),
  duration: Number(row.trackTimeMillis) || 0,
  img: String(row.artworkUrl100 ?? '').replace('100x100bb', '1000x1000bb'),
  qualitys: DEFAULT_QUALITYS,
})

/** iTunes Search 兜底：无需 token，amp-api 401/超时也能出结果 */
const searchItunes = async (keyword, page, limit) => {
  const fetchLimit = Math.min(200, Math.max(limit * page, limit))
  const storefront = getAmStorefront()
  const countries = storefront === 'us' ? ['us'] : [storefront, 'us']
  let lastError = null
  for (const country of countries) {
    try {
      const lang = ['cn', 'hk', 'tw'].includes(country) ? 'zh_cn' : 'en_us'
      const url =
        `https://itunes.apple.com/search?term=${encodeURIComponent(keyword)}` +
        `&entity=song&media=music&limit=${fetchLimit}` +
        `&country=${country}&lang=${lang}`
      const body = await fetchText(url, { Accept: 'application/json', 'User-Agent': WEB_UA })
      const root = JSON.parse(body)
      const rows = Array.isArray(root?.results) ? root.results : []
      const list = rows
        .slice((page - 1) * limit, page * limit)
        .map(mapItunesSong)
        .filter((item) => item.songmid && item.name)
      if (list.length) return list
    } catch (err) {
      lastError = err
      log.warn(`am_itunes_fail country=${country} reason=${err?.message || 'unknown'}`)
    }
  }
  if (lastError) throw lastError
  return []
}

/**
 * 白音乐同款搜索接口：amp-api-edge + 地区 storefront，
 * 参数与其 AmApi.search 保持一致；失败时用 iTunes Search 兜底。
 */
const searchApple = async (keyword, page, limit) => {
  const storefront = getAmStorefront()
  const offset = Math.max(0, (page - 1) * limit)
  try {
    const url =
      `https://amp-api-edge.music.apple.com/v1/catalog/${storefront}/search` +
      `?term=${encodeURIComponent(keyword)}` +
      `&types=songs` +
      `&limit=${encodeURIComponent(limit)}&offset=${encodeURIComponent(offset)}` +
      `&l=zh-Hans-CN&platform=web` +
      `&with=lyricHighlights,serverBubbles&omit%5Bresource%5D=autos` +
      `&fields%5Bsongs%5D=name,artistName,albumName,artwork,durationInMillis,url`
    const root = await appleGet(url, storefront)
    const data = root?.results?.songs?.data ?? []
    const resources = root?.resources?.songs ?? {}
    const list = data
      .map((item) => resources[String(item.id)] ?? item)
      .map(mapAppleSong)
      .filter((item) => item.songmid && item.name)
    if (list.length) return list
  } catch (err) {
    log.warn(`am_edge_search_fail storefront=${storefront} reason=${err?.message || 'unknown'}`)
  }

  try {
    return await searchItunes(keyword, page, limit)
  } catch (err) {
    log.warn(`am_itunes_fallback_fail reason=${err?.message || 'unknown'}`)
  }
  return []
}

const getQualitys = () => [...LINGLAN_AM_QUALITYS]

const pickQualitys = (item) => {
  if (item?.types?.length) return item.types.map((type) => type?.type ?? type)
  if (item?.qualitys?.length) return item.qualitys.map((type) => type?.type ?? type)
  return getQualitys()
}

const normalizeItem = (item) => {
  if (!item || typeof item !== 'object') return null
  const songmid = String(
    item.songmid ?? item.id ?? item.songId ?? item.adamId ?? item?.meta?.songId ?? ''
  ).trim()
  if (!songmid) return null
  const name = String(item.name ?? item.title ?? '').trim()
  if (!name) return null

  const qualitys = pickQualitys(item)
  const types = qualitys.map((type) => ({
    type,
    size: item?.types?.find?.((t) => t?.type === type)?.size ?? null,
  }))
  const _types = Object.fromEntries(types.map(({ type, size }) => [type, { size }]))
  const img = String(item.img ?? item.picUrl ?? item.cover ?? item?.meta?.picUrl ?? '')

  return {
    ...item,
    id: String(item.id ?? songmid),
    songmid,
    name,
    singer: String(
      item.singer ?? item.artist ?? item.artists?.map?.((a) => a?.name)?.join('、') ?? ''
    ),
    albumName: String(item.albumName ?? item.album ?? ''),
    source: 'am',
    interval:
      typeof item.interval === 'string'
        ? item.interval
        : formatPlayTime(Number(item.duration ?? item.interval ?? 0) / 1000 || 0),
    img,
    lrc: item.lrc ?? null,
    types,
    _types,
    typeUrl: item.typeUrl ?? {},
    meta: {
      ...(item.meta ?? {}),
      songId: songmid,
      picUrl: img,
      qualitys: types,
      _qualitys: _types,
    },
  }
}

const normalizeList = (data) => {
  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(data?.list)
      ? data.list
      : Array.isArray(data?.songs)
        ? data.songs
        : Array.isArray(data?.data?.list)
          ? data.data.list
          : []
  const seen = new Set()
  const list = []
  for (const raw of rawList) {
    const item = normalizeItem(raw)
    if (!item || seen.has(item.songmid)) continue
    seen.add(item.songmid)
    list.push(item)
  }
  return list
}

const getAdapter = () => resolveUserApiAdapter('am').adapter

const formatMs = (ms) => {
  const value = Math.max(0, Math.round(Number(ms) || 0))
  const m = String(Math.floor(value / 60000)).padStart(2, '0')
  const s = String(Math.floor((value % 60000) / 1000)).padStart(2, '0')
  const f = String(value % 1000).padStart(3, '0')
  return `${m}:${s}.${f}`
}

const stripXmlTags = (text) => String(text ?? '').replace(/<[^>]*>/g, '')

const parseTtmlTime = (value) => {
  const text = String(value ?? '').trim()
  if (!text) return null
  const parts = text.split(':').map(Number)
  if (parts.some((n) => !Number.isFinite(n))) return null
  if (parts.length === 3) return Math.round((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000)
  if (parts.length === 2) return Math.round((parts[0] * 60 + parts[1]) * 1000)
  return Math.round(parts[0] * 1000)
}

const ttmlAttr = (attrs, name) => {
  const matched = new RegExp(`${name}\\s*=\\s*"([^"]*)"`).exec(attrs)
  return matched ? matched[1] : ''
}

/** 解析 AMLL TTML DB 的 TTML，生成逐字歌词（并转简体） */
const parseAmllTtml = (xml) => {
  const lyricLines = []
  const wordLines = []
  const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/g
  let matched
  while ((matched = pRe.exec(xml))) {
    const attrs = matched[1]
    const inner = matched[2]
    const lineStart = parseTtmlTime(ttmlAttr(attrs, 'begin')) ?? 0
    const lineEnd = parseTtmlTime(ttmlAttr(attrs, 'end')) ?? lineStart
    const words = []
    const spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span>/g
    let span
    while ((span = spanRe.exec(inner))) {
      const text = simplify(he.decode(stripXmlTags(span[2]))).trim()
      if (!text) continue
      const begin = parseTtmlTime(ttmlAttr(span[1], 'begin')) ?? lineStart
      const end = parseTtmlTime(ttmlAttr(span[1], 'end')) ?? begin
      words.push({ start: begin, end, text })
    }
    if (!words.length) {
      const text = simplify(
        he.decode(stripXmlTags(inner.replace(/<br\s*\/?>/gi, ' ')))
      ).trim()
      if (!text) continue
      words.push({ start: lineStart, end: lineEnd, text })
    }
    const lineText = words.map((word) => word.text).join('')
    if (!lineText.trim()) continue
    lyricLines.push(`[${formatMs(lineStart)}]${lineText}`)
    wordLines.push(
      `[${formatMs(lineStart)}]${words
        .map(
          (word) =>
            `<${Math.max(0, word.start - lineStart)},${Math.max(1, word.end - word.start)}>${word.text}`
        )
        .join('')}`
    )
  }
  if (!lyricLines.length) return null
  return {
    ...EMPTY_LYRIC,
    lyric: lyricLines.join('\n'),
    lxlyric: `[lx:force-word]\n${wordLines.join('\n')}`,
  }
}

/** Apple Music 逐字歌词：AMLL TTML DB（社区 TTML，带逐字时间轴） */
const getAmllLyric = async (songmid) => {
  const url = `https://amll-ttml-db.stevexmh.net/am/${encodeURIComponent(songmid)}`
  const { body, statusCode } = await httpFetch(url, {
    headers: { Accept: 'text/plain', 'User-Agent': WEB_UA },
    timeout: 20000,
    skipBusinessCheck: true,
  }).promise
  if (statusCode !== 200 || typeof body !== 'string' || !body.includes('<tt')) return null
  return parseAmllTtml(body)
}

/** 兜底：Lyrically API（逐字 JSON / LRC），统一转简体 */
const getThirdPartyLyric = async (songmid) => {
  const url = `https://lyrics.paxsenix.org/apple-music/lyrics?id=${encodeURIComponent(songmid)}&ttml=false`
  const body = await fetchText(url, {
    Accept: 'application/json',
    'User-Agent': WEB_UA,
  })
  const root = JSON.parse(body)

  if (root?.error) return null

  if (typeof root?.lrc === 'string' && root.lrc.trim()) {
    return { ...EMPTY_LYRIC, lyric: simplify(root.lrc.trim()) }
  }

  const content = Array.isArray(root?.content) ? root.content : []
  const lyricLines = []
  const wordLines = []
  for (const line of content) {
    const start = Number(line?.timestamp) || 0
    const end = Number(line?.endtime) || start
    const textArray = Array.isArray(line?.text) ? line.text : []
    const words = textArray
      .map((word) => ({
        start: Number(word?.timestamp) || start,
        end: Number(word?.endtime) || end,
        text: simplify(String(word?.text ?? '')),
      }))
      .filter((word) => word.text)
    if (words.length) {
      const text = words
        .map((w) => w.text)
        .join('')
        .trim()
      if (!text) continue
      lyricLines.push(`[${formatMs(start)}]${text}`)
      wordLines.push(
        `[${formatMs(start)}]${words
          .map(
            (word) =>
              `<${Math.max(0, word.start - start)},${Math.max(1, word.end - word.start)}>${word.text}`
          )
          .join('')}`
      )
    } else {
      const text = simplify(String(line?.plain ?? '')).trim()
      if (text) lyricLines.push(`[${formatMs(start)}]${text}`)
    }
  }
  if (!lyricLines.length) return null
  return {
    ...EMPTY_LYRIC,
    lyric: lyricLines.join('\n'),
    lxlyric: wordLines.length ? `[lx:force-word]\n${wordLines.join('\n')}` : '',
  }
}

const getAmLyric = async (songmid) => {
  // 内置接口开启时优先用它提供的 Apple 逐字 TTML（繁体会统一转简体）。
  if (isBuiltinAmEnabled()) {
    const ttml = await getBuiltinAmTtml(songmid)
    if (ttml) {
      const parsed = parseAmllTtml(ttml)
      if (parsed?.lyric) return parsed
    }
  }
  const amll = await getAmllLyric(songmid).catch((err) => {
    log.warn(`am_lyric_amll_fail id=${songmid} reason=${err?.message || 'unknown'}`)
    return null
  })
  if (amll?.lyric) return amll
  const fallback = await getThirdPartyLyric(songmid).catch((err) => {
    log.warn(`am_lyric_lyrically_fail id=${songmid} reason=${err?.message || 'unknown'}`)
    return null
  })
  return fallback?.lyric ? fallback : { ...EMPTY_LYRIC }
}

const am = {
  musicSearch: {
    limit: DEFAULT_LIMIT,
    total: 0,
    page: 0,
    allPage: 1,

    async search(keyword, page = 1, limit = DEFAULT_LIMIT) {
      // 搜索固定走内置 amp-api-edge 接口（长按 AM 芯片切换 storefront），不再走插件。
      const list = normalizeList(await searchApple(keyword, page, limit))
      this.page = page
      this.total = list.length
      this.allPage = 1
      log.info(`search_done source=am keyword="${keyword}" count=${list.length}`)
      return {
        list,
        allPage: 1,
        limit,
        total: list.length,
        source: 'am',
        page,
      }
    },
  },

  getMusicUrl(songInfo, type) {
    const configured = resolveUserApiAdapter('am')
    if (/^user_api/.test(configured.id) && configured.adapter?.getMusicUrl) {
      return configured.adapter.getMusicUrl(songInfo, type)
    }
    return {
      canceleFn() {},
      promise: getLinglanAmPlayUrl(songInfo, type).then((result) => ({
        type: result.type,
        url: result.url,
        isQualityFallback: false,
        amMeta: result.amMeta,
      })),
    }
  },

  getLyric(songInfo) {
    // 歌词也由内置链路提供（AMLL TTML DB 逐字 + Lyrically 兜底），不依赖插件。
    const songmid = String(songInfo?.songmid ?? songInfo?.id ?? '').trim()
    return {
      promise: songmid ? getAmLyric(songmid) : Promise.resolve({ ...EMPTY_LYRIC }),
    }
  },

  getPic(songInfo) {
    const existing = songInfo?.img ?? songInfo?.meta?.picUrl
    const adapter = getAdapter()
    if (adapter?.getPic) return adapter.getPic(songInfo)
    return { promise: Promise.resolve(existing ?? '') }
  },

  getMusicDetailPageUrl(songInfo) {
    const songmid = String(songInfo?.songmid ?? songInfo?.id ?? '').trim()
    return songmid ? `https://music.apple.com/song/${encodeURIComponent(songmid)}` : ''
  },
}

export default am
