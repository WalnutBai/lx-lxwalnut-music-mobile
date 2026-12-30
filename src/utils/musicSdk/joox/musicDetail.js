import { inflate } from 'pako'
import { httpFetch } from '../../request'
import { sizeFormate } from '../../index'
import { simplify } from '@/utils/simplify-chinese-main'
import { parse as parseQrc } from '../tx/utils/qrcParse'
import { searchLog } from '@/utils/log'

const log = searchLog

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36'
const COOKIE = 'wmid=142420656; user_type=1; country=id; session_key=2a5d97d05dc8fe238150184eaf3519ad;'

const pageHeaders = {
  'User-Agent': UA,
  Cookie: COOKIE,
  'X-Forwarded-For': '36.73.34.109',
  Accept: '*/*',
}

// 取流接口（music_express）用的客户端标识，请求体是固定 XML。
const EXPRESS_URL = 'https://hk.app.joox.com/fcgi-bin/music_express'
const EXPRESS_UA = 'JOOX 70003(android 10)'

// 与 plugins/lyricWord.ts 的标记保持一致：带这个前缀的歌词无视开关强制逐字
const FORCE_WORD_LYRIC_TAG = '[lx:force-word]'

// 探测结果缓存与并发参数
// 列表/弹窗探测：正常节点 50~600ms 返回，1.5s 还没结果的节点基本不可用；
// 不设上限会让「歌曲没有的档位」等最慢的 403 把整轮拖到 2s 以上。
const PROBE_TIMEOUT_MS = 1500
// 播放取流：慢节点也值得等，避免把可播档位误判为不可用
const PLAY_PROBE_TIMEOUT_MS = 12000

/**
 * 音质档位 -> music_express 的文件名前缀。
 *
 * 实测（对多个 songmid 逐个前缀探测真实下载）：
 *   AIM0 + .flac ≈ 母带      FLAC  (214 MB，多数歌曲可用)
 *   Q0M0 + .flac ≈ 全景声    FLAC  (33 MB，多数歌曲可用)
 *   RS01 + .flac ≈ 臻品无损  FLAC  (88.99 MB，仅部分歌曲有，探测不到就不展示)
 *   F000 + .flac ≈ 无损      FLAC  (34 MB，全部可用)
 *   M800 + .mp3  ≈ 320kbps   MP3
 *   M500 + .mp3  ≈ 128kbps   MP3
 *   C400 / C200 + .m4a 是低码率 AAC，不映射到 lx 档位；
 *   RS02 + 任意后缀只会拿到 0.89 MB 的 mp3 试听片段，同样不映射。
 *
 * 档位是否展示一律以 fetchActualQualities 的真实探测结果为准：
 * 歌曲没有的档位探测失败 -> 不展示，不会出现「有标签但取不到流」。
 */
const QUALITY_FILE_PREFIX = {
  master: { prefix: 'AIM0', ext: 'flac' },
  atmos: { prefix: 'Q0M0', ext: 'flac' },
  hires: { prefix: 'RS01', ext: 'flac' },
  flac: { prefix: 'F000', ext: 'flac' },
  '320k': { prefix: 'M800', ext: 'mp3' },
  '128k': { prefix: 'M500', ext: 'mp3' },
}

// 展示与回退都按这个顺序（与 QUALITY_RANK 的高低一致）
export const JOOX_QUALITY_ORDER = ['master', 'atmos', 'hires', 'flac', '320k', '128k']

// 高档位取流失败时依次回退（母带/无损拿不到就退到有损，不让播放卡死）
const QUALITY_FALLBACK = {
  master: ['atmos', 'hires', 'flac', '320k', '128k'],
  atmos: ['hires', 'flac', '320k', '128k'],
  hires: ['flac', '320k', '128k'],
  flac: ['320k', '128k'],
  '320k': ['128k'],
  '128k': [],
}

// songId -> { expire, data }；songmid 与歌词都来自同一次页面请求，缓存复用
const pageCache = new Map()
const CACHE_TTL = 10 * 60 * 1000
const CACHE_MAX = 100

// fileName(前缀+songmid+后缀) -> { expire, data }；探测成功的直链供播放/弹窗/下载复用
const probeCache = new Map()
const PROBE_CACHE_TTL = 5 * 60 * 1000
const PROBE_CACHE_MAX = 200
// 同一个文件名正在探测时复用同一个 Promise，避免搜索列表与播放同时打两遍
const probeInflight = new Map()

// songId -> { expire, data }；搜索结果与下载弹窗重复打开时直接复用上次的档位表
const qualitiesCache = new Map()
const QUALITIES_CACHE_TTL = 3 * 60 * 1000

export const resolveJooxSongId = (songInfo) => {
  const raw =
    songInfo?.songmid ??
    songInfo?.meta?.songId ??
    songInfo?.meta?.id ??
    songInfo?.id ??
    ''
  return String(raw).replace(/^joox_/, '').trim()
}

const cacheGet = (key) => {
  const cached = pageCache.get(key)
  if (cached && cached.expire > Date.now()) return cached.data
  return null
}

const cacheSet = (key, data) => {
  if (pageCache.size >= CACHE_MAX) pageCache.clear()
  pageCache.set(key, { expire: Date.now() + CACHE_TTL, data })
}

/**
 * 歌曲详情页（__NEXT_DATA__）是 songmid 与歌词的唯一可靠来源：
 * 官方 openjoox2/v1/track 接口需要额外鉴权（实测 401），搜索接口又不返回 songmid。
 * 页面里能同时拿到 songmid、封面和 base64 的 LRC 歌词，一次请求全解决。
 */
const fetchSongPage = async (songId) => {
  const cached = cacheGet(songId)
  if (cached) return cached

  const url = `https://www.joox.com/hk/single/${encodeURIComponent(songId)}`
  const { body, statusCode } = await httpFetch(url, {
    headers: pageHeaders,
    timeout: 20000,
  }).promise
  if (statusCode !== 200) throw new Error(`JOOX 歌曲页请求失败(${statusCode})`)

  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const matched = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(text)
  if (!matched) throw new Error('JOOX 歌曲页未找到 __NEXT_DATA__')

  let pageProps
  try {
    pageProps = JSON.parse(matched[1])?.props?.pageProps
  } catch (err) {
    throw new Error('JOOX 歌曲页 JSON 解析失败')
  }
  if (!pageProps) throw new Error('JOOX 歌曲页缺少 pageProps')

  const singleInfo = pageProps.singleInfo ?? {}
  // QRC 逐字歌词不在 singleInfo / playerSongData 里，而在 passingArgumentsData
  // （实测 qrc_exist=1 时 qrc_content 是 base64 的 QRC XML，与 QQ 音乐同格式）。
  const passing = pageProps.passingArgumentsData ?? {}
  const data = {
    songmid: singleInfo.songmid ?? '',
    name: singleInfo.title ?? '',
    img: singleInfo.imgSrc ?? '',
    lyric: typeof pageProps.singleLyric === 'string' ? pageProps.singleLyric : '',
    qrc: typeof passing.qrc_content === 'string' ? passing.qrc_content : '',
    lrc: typeof passing.lrc_content === 'string' ? passing.lrc_content : '',
  }
  cacheSet(songId, data)
  return data
}

const fetchSongmid = async (songId) => {
  const data = await fetchSongPage(songId)
  if (!data.songmid) throw new Error('JOOX 未返回 songmid')
  return data.songmid
}

// music_express 的响应是 4 字节长度头 + zlib/gzip 压缩的 XML（Content-Type 是
// application/octet-stream），所以必须按二进制取回再自己解压。
const unpackExpressBody = (raw) => {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw)
  if (!bytes.length) return ''

  // gzip 魔数
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      return Buffer.from(inflate(bytes)).toString('utf8')
    } catch {
      /* 落到下面继续尝试 */
    }
  }
  // 前 16 字节内找 zlib 头（0x78），跳过多余的长度前缀
  for (let offset = 0; offset < Math.min(16, bytes.length); offset++) {
    if (bytes[offset] !== 0x78) continue
    try {
      return Buffer.from(inflate(bytes.subarray(offset))).toString('utf8')
    } catch {
      /* 换下一个偏移 */
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

// XML 实体反转义：vkey 里的 &amp;hdnts=... 必须还原成 & 才是合法 query
const unescapeXml = (text) =>
  text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")

const buildExpressBody = (musicname) => `<?xml version="1.0" encoding="utf-8"?>
<root><uid>0</uid><sid/><v>90</v><cv>70003</cv><ct>1</ct><OpenUDID>0</OpenUDID><mcc>460</mcc><mnc>01</mnc><br>0</br><chid>001</chid><webp>0</webp><gray>0</gray><patch>105</patch><jailbreak>0</jailbreak><nettype>2</nettype><qq>0</qq><authst/><localvip>2</localvip><cid>352</cid><platform>ios</platform><downloadfrom>0</downloadfrom><musicname>${musicname}</musicname></root>`

/**
 * 向 music_express 换取带签名的直链。
 *
 * 响应结构：
 *   <servers><server>http://hk.stream.music.joox.com/</server>…</servers>
 *   <hdVkey><item name="M800….mp3">VKEY&amp;hdnts=exp=…~hmac=…</item></hdVkey>
 * 只有 item 里的 vkey 对应的直链能下载（顶层 <vkey> 是通用 vkey，实测 401）。
 */
const fetchExpressUrls = async (musicname) => {
  const { body, statusCode } = await httpFetch(EXPRESS_URL, {
    method: 'post',
    headers: {
      'User-Agent': EXPRESS_UA,
      'Content-Type': 'application/xml',
    },
    body: buildExpressBody(musicname),
    binary: true,
    timeout: 20000,
  }).promise
  if (statusCode !== 200) throw new Error(`JOOX 取流接口失败(${statusCode})`)

  const xml = unpackExpressBody(body)

  const servers = []
  for (const matched of xml.matchAll(/<server>([^<]+)<\/server>/g)) {
    const server = matched[1].trim()
    if (/^https?:\/\//i.test(server)) servers.push(server)
  }
  if (!servers.length) throw new Error('JOOX 取流接口未返回服务器地址')

  // 优先用 hdVkey 里与文件名对应的 item vkey；顶层 vkey 实测恒 401，只作兜底
  const itemRegex = new RegExp(
    `<item name="${musicname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">([^<]*)</item>`
  )
  const itemMatched = itemRegex.exec(xml)
  const vkeys = []
  if (itemMatched?.[1]?.trim()) vkeys.push(unescapeXml(itemMatched[1].trim()))
  if (!vkeys.length) {
    const topVkey = /<vkey>([^<]*)<\/vkey>/.exec(xml)
    if (topVkey?.[1]?.trim()) vkeys.push(unescapeXml(topVkey[1].trim()))
  }
  if (!vkeys.length) throw new Error('JOOX 取流接口未返回 vkey')

  // servers 顺序每次不同，ak-hk 与 hk 两个节点都可用，逐个尝试
  const urls = []
  for (const server of servers) {
    for (const vkey of vkeys) {
      const query = `vkey=${vkey}&uin=0&guid=0`
      // 统一升到 https，避免明文音频在 Android 上被拦截
      urls.push(`${server.replace(/^http:\/\//i, 'https://').replace(/\/+$/, '')}/${musicname}?${query}`)
    }
  }
  return urls
}

/**
 * 探测候选直链，返回最先可用的一条（连同总字节数）。
 *
 * servers 与 vkey 的组合并非全部可用：实测 ak-hk 节点对某些文件名会 403，
 * 而 hk 节点正常，且 <servers> 的顺序每次响应都不同。直接取 urls[0] 会随机翻车，
 * 所以这里用 `Range: bytes=0-0` 并发探测所有候选，谁先返回 200/206 就用谁
 * （此前顺序等待时，一旦排在后面的节点慢/挂，整轮探测会被拖到 2s 以上）。
 * 顺带从 content-range 拿到真实体积，供 fetchActualQualities 复用。
 */
const probePlayableUrl = async (urls, timeout = PROBE_TIMEOUT_MS) => {
  if (!urls.length) return null

  const probeOne = async (url) => {
    const { headers: respHeaders, statusCode } = await httpFetch(url, {
      headers: { 'User-Agent': EXPRESS_UA, Range: 'bytes=0-0' },
      timeout,
    }).promise
    if (statusCode !== 200 && statusCode !== 206) return null

    const headerMap = respHeaders ?? {}
    const contentRange =
      headerMap['content-range'] ?? headerMap['Content-Range'] ?? headerMap['contentRange']
    let total = 0
    if (typeof contentRange === 'string') {
      total = Number.parseInt(contentRange.split('/').pop(), 10) || 0
    }
    return { url, total }
  }

  try {
    // 任一候选成功即返回；全部失败/超时才判定不可用
    return await Promise.any(
      urls.map((url) =>
        probeOne(url).then((result) => {
          if (!result) throw new Error('unplayable')
          return result
        })
      )
    )
  } catch {
    return null
  }
}

const getProbeCache = (musicname) => {
  const cached = probeCache.get(musicname)
  if (cached && cached.expire > Date.now()) return cached.data
  probeCache.delete(musicname)
  return null
}

const setProbeCache = (musicname, data) => {
  if (probeCache.size >= PROBE_CACHE_MAX) probeCache.clear()
  probeCache.set(musicname, { expire: Date.now() + PROBE_CACHE_TTL, data })
}

/**
 * 按 songmid + 档位取可用直链。
 * 结果缓存 5 分钟（vkey 签名实测有效期 24h），搜索列表探测过的档位在播放时直接命中。
 */
const resolvePlayableUrl = async (musicname, timeout = PROBE_TIMEOUT_MS) => {
  const cached = getProbeCache(musicname)
  if (cached) return cached

  const inflight = probeInflight.get(musicname)
  if (inflight) return inflight

  const task = fetchExpressUrls(musicname)
    .then((urls) => probePlayableUrl(urls, timeout))
    .then((playable) => {
      if (playable) setProbeCache(musicname, playable)
      return playable
    })
    .finally(() => {
      probeInflight.delete(musicname)
    })
  probeInflight.set(musicname, task)
  return task
}

/**
 * 取播放地址。
 *
 * 取流链路：songId -> 歌曲页拿 songmid -> music_express 拿 vkey/服务器 -> 拼直链 -> 探测可用节点。
 * 高档位取不到时按 QUALITY_FALLBACK 逐级回退，保证能播。
 */
export const getMusicUrl = (songInfo, type) => {
  const requestObj = {}
  requestObj.promise = (async () => {
    const songId = resolveJooxSongId(songInfo)
    if (!songId) throw new Error('JOOX 缺少歌曲 ID')

    const songmid = await fetchSongmid(songId)

    // 列表探测已确认歌曲有哪些档位时，直接跳过不可用的回退档，少打几轮 express/probe；
    // 用户显式请求的档位仍然照测（列表探测用的是短超时，不能拿它当最终结论）。
    const knownQualities = qualitiesCache.get(songId)
    const knownAvailable =
      knownQualities && knownQualities.expire > Date.now() ? knownQualities.data : null
    const tryQualities = [type, ...(QUALITY_FALLBACK[type] ?? [])].filter(
      (quality) => quality === type || !knownAvailable || knownAvailable[quality]
    )
    let lastErr = null
    for (const quality of tryQualities) {
      const file = QUALITY_FILE_PREFIX[quality]
      if (!file) continue
      const musicname = `${file.prefix}${songmid}.${file.ext}`
      try {
        const playable = await resolvePlayableUrl(musicname, PLAY_PROBE_TIMEOUT_MS)
        if (!playable) throw new Error('所有候选节点均不可用')
        log.warn(
          `load_url_ok source=joox song_id=${songId} requested=${type} actual=${quality} bytes=${playable.total}`
        )
        return { url: playable.url, type: quality, headers: { 'User-Agent': EXPRESS_UA } }
      } catch (err) {
        lastErr = err
        log.warn(
          `load_url_retry source=joox song_id=${songId} quality=${quality} reason=${err?.message || 'unknown'}`
        )
      }
    }

    log.error(
      `load_url_failed source=joox stage=get_music_url song_id=${songId} reason=${
        lastErr?.message || 'unknown'
      }`
    )
    throw lastErr ?? new Error('JOOX 获取播放地址失败')
  })()
  return requestObj
}

/**
 * 取歌词。
 *
 * 优先用页面 passingArgumentsData.qrc_content（base64 的 QRC XML，含逐字时间），
 * 复用 QQ 音乐的 qrcParse 拆成逐行 lyric + 逐字 lxlyric；没有 QRC 时回退到
 * singleLyric / lrc_content 的普通 LRC（只有逐行）。
 * 两条路径都做繁转简：simplify 是单字映射，时间标签是纯数字不受影响。
 */
const EMPTY_LYRIC = { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }

const decodeBase64 = (value) => {
  try {
    return Buffer.from(value, 'base64').toString('utf8')
  } catch {
    return ''
  }
}

export const getLyric = (songInfo) => {
  const requestObj = {}
  requestObj.promise = (async () => {
    const songId = resolveJooxSongId(songInfo)
    if (!songId) return { ...EMPTY_LYRIC }

    const data = await fetchSongPage(songId)

    // 优先用 QRC 逐字歌词：它同时带行时间与逐字时间，parse() 会拆成
    // lyric（逐行）+ lxlyric（逐字），格式与 QQ 音乐完全一致，播放器可直接复用。
    if (data.qrc) {
      const qrcXml = decodeBase64(data.qrc)
      if (qrcXml) {
        let parsed
        try {
          parsed = parseQrc(qrcXml, '', '')
        } catch (err) {
          log.warn(`qrc_parse_failed source=joox song_id=${songId} reason=${err?.message}`)
          parsed = null
        }
        if (parsed?.lyric) {
          const lyric = simplify(parsed.lyric).trim()
          // 逐字时间标签是纯数字，不会被繁转简改动；只转换其中的汉字。
          // 加强制标记：旧缓存（无标记）会触发 online.ts 强制回源一次，
          // 新缓存带标记后正常命中，不会每次播放都重新拉歌词。
          const chase = parsed.chase ? simplify(parsed.chase).trim() : ''
          const lxlyric = chase ? `${FORCE_WORD_LYRIC_TAG}\n${chase}` : ''
          log.warn(
            `lyric_parse source=joox song_id=${songId} type=qrc lines=${lyric.split('\n').length} word_lines=${
              chase ? chase.split('\n').length : 0
            }`
          )
          return { lyric, tlyric: '', rlyric: '', lxlyric }
        }
      }
    }

    // 回退：没有 QRC 的歌用页面里的普通 LRC（逐行）
    const raw = data.lyric || data.lrc
    if (!raw) {
      log.warn(`lyric_empty source=joox song_id=${songId}`)
      return { ...EMPTY_LYRIC }
    }

    const text = decodeBase64(raw)
    if (!text) {
      log.warn(`lyric_decode_failed source=joox song_id=${songId}`)
      return { ...EMPTY_LYRIC }
    }

    const lyric = simplify(text).trim()
    if (!lyric) return { ...EMPTY_LYRIC }

    log.warn(`lyric_parse source=joox song_id=${songId} type=lrc lines=${lyric.split('\n').length}`)
    return { lyric, tlyric: '', rlyric: '', lxlyric: '' }
  })().catch((err) => {
    log.warn(`lyric_fetch_failed source=joox reason=${err?.message || 'unknown'}`)
    return { ...EMPTY_LYRIC }
  })
  return requestObj
}

/**
 * 取封面：优先用搜索结果里已选好的最高清晰度图片；
 * 缺失时回退歌曲页的 imgSrc（640）。
 */
export const getPic = (songInfo) => {
  const requestObj = {}
  requestObj.promise = (async () => {
    const existing = songInfo?.img || songInfo?.meta?.picUrl
    if (existing) return existing

    const songId = resolveJooxSongId(songInfo)
    if (!songId) return ''
    const data = await fetchSongPage(songId)
    return data.img || ''
  })().catch(() => '')
  return requestObj
}

export const getMusicDetailPageUrl = (songInfo) => {
  const songId = resolveJooxSongId(songInfo)
  return songId ? `https://www.joox.com/hk/single/${encodeURIComponent(songId)}` : ''
}

/**
 * 补全真实体积。
 *
 * JOOX 搜索接口不返回文件大小，下载弹窗/搜索列表用 music_express 的 Range 请求
 * 探测各档位实际字节数：服务端对 `bytes=0-0` 稳定返回 `content-range: bytes 0-0/总长`，
 * 比 HEAD 更可靠（部分 CDN 对 HEAD 返回 403）。
 * 探测失败的档位直接不展示，避免弹窗里出现 UNKNOWN。
 */
/**
 * @returns {Promise<Record<string, { size: string }> | null>}
 */
export const fetchActualQualities = async (musicInfo) => {
  const songId = resolveJooxSongId(musicInfo)
  if (!songId) return null

  const cached = qualitiesCache.get(songId)
  if (cached && cached.expire > Date.now()) return cached.data

  let songmid
  try {
    songmid = await fetchSongmid(songId)
  } catch (err) {
    log.warn(`actual_qualities_fail source=joox stage=songmid reason=${err?.message}`)
    return null
  }

  const sizes = {}
  // 六档位全并发：express 单次约 200~300ms，候选直链内部再并发探测，
  // 一轮实测可从 4.8s 降到 1.5s 内（不可用档位受单候选 1.5s 超时约束）。
  const entries = JOOX_QUALITY_ORDER.map((quality) => [quality, QUALITY_FILE_PREFIX[quality]]).filter(
    ([, file]) => !!file
  )
  await Promise.all(
    entries.map(async ([quality, file]) => {
      const musicname = `${file.prefix}${songmid}.${file.ext}`
      try {
        // 与播放取流共用同一个探测/缓存逻辑：只有真正可下载的档位才展示体积
        const playable = await resolvePlayableUrl(musicname)
        if (playable?.total > 0) sizes[quality] = playable.total
      } catch {
        /* 该档位不可用，不展示 */
      }
    })
  )

  if (!Object.keys(sizes).length) {
    log.warn(`actual_qualities_empty source=joox song_id=${songId}`)
    qualitiesCache.set(songId, { expire: Date.now() + 60 * 1000, data: null })
    return null
  }

  const result = {}
  for (const [quality, bytes] of Object.entries(sizes)) {
    result[quality] = { size: sizeFormate(bytes) }
  }
  if (qualitiesCache.size >= CACHE_MAX) qualitiesCache.clear()
  qualitiesCache.set(songId, { expire: Date.now() + QUALITIES_CACHE_TTL, data: result })
  log.warn(
    `actual_qualities source=joox song_id=${songId} ${Object.entries(sizes)
      .map(([quality, bytes]) => `${quality}=${sizeFormate(bytes)}`)
      .join(' ')}`
  )
  return result
}
