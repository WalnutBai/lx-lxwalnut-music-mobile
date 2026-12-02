import RNFetchBlob from 'rn-fetch-blob'
import { httpFetch } from '../../request'
import { sizeFormate } from '../../index'
import { getConfiguredUserApiId } from '@/core/userApi'
import { searchLog } from '@/utils/searchLog'
import { decryptQsUrl, resolveKey, decryptAudioAsync } from '@/utils/qsCencDecrypt'

const log = searchLog

// seo_track 有多个等价域名，不同网络环境下连通性不同（有的运营商 api.qishui.com 不通）。
// beta-luna 是抖音官方域名，国内连通性更好，作为首选；失败自动切备用。
const DETAIL_HOSTS = [
  'https://beta-luna.douyin.com/luna/h5/seo_track',
  'https://api.qishui.com/luna/h5/seo_track',
]
let preferredDetailHost = 0
// 分享页/客户端用的都是这个 UA，直链归属 douyinvod，带上 Referer 更稳
const UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'

const detailHeaders = {
  'User-Agent': UA,
  Accept: 'application/json',
  Referer: 'https://music.douyin.com/',
}

const playHeaders = {
  'User-Agent': UA,
  Referer: 'https://music.douyin.com/',
}

// track_id -> { expire, data }；直链本身有 24h 有效期，这里只压掉短时间内的重复请求
const trackCache = new Map()
const CACHE_TTL = 5 * 60 * 1000
const CACHE_MAX = 100

export const resolveQsTrackId = (songInfo) => {
  const raw =
    songInfo?.songmid ||
    songInfo?.meta?.songmid ||
    songInfo?.meta?.songId ||
    songInfo?.meta?.id ||
    songInfo?.id ||
    ''
  return String(raw).replace(/^qs_/, '').trim()
}

// 依次尝试各域名，成功即缓存该域名为首选；单次超时缩短到 8s 让切换更快。
const fetchSeoTrackOnce = (url, trackId) =>
  httpFetch(url, {
    headers: detailHeaders,
    params: { track_id: trackId },
    timeout: 8000,
  }).promise.then(({ body }) => {
    const data = typeof body === 'string' ? JSON.parse(body) : body
    // 有的曲目只有歌词没有播放信息，歌词请求不能因为缺 track_player 直接失败
    if (!data || typeof data !== 'object' || (!data.track_player && !data.lyric?.content)) {
      throw new Error('汽水音乐未返回播放信息')
    }
    return data
  })

const fetchSeoTrack = async (trackId) => {
  const now = Date.now()
  const cached = trackCache.get(trackId)
  if (cached && cached.expire > now) return cached.data

  // 把首选域名排到最前，其余依次跟随
  const order = [preferredDetailHost, ...DETAIL_HOSTS.map((_, i) => i)].filter(
    (v, i, a) => a.indexOf(v) === i
  )
  let lastErr = null
  for (const hostIndex of order) {
    try {
      const data = await fetchSeoTrackOnce(DETAIL_HOSTS[hostIndex], trackId)
      preferredDetailHost = hostIndex
      if (trackCache.size >= CACHE_MAX) trackCache.clear()
      trackCache.set(trackId, { expire: now + CACHE_TTL, data })
      log.warn(`seo_track_ok host=${hostIndex} track_id=${trackId}`)
      return data
    } catch (err) {
      lastErr = err
      log.warn(`seo_track_fail host=${hostIndex} track_id=${trackId} reason=${err?.message}`)
    }
  }
  throw lastErr || new Error('汽水音乐未返回播放信息')
}

const QUALITY_SCORE = {
  highest: 3,
  higher: 2,
  medium: 1,
}

const selectVideo = (videos, type) => {
  const candidates = (Array.isArray(videos) ? videos : []).filter(
    (item) => item && (item.main_url || item.backup_url)
  )
  if (!candidates.length) return null
  const score = (item) => QUALITY_SCORE[item.video_meta?.quality] ?? 0
  const sorted = candidates.slice().sort((a, b) => score(b) - score(a))
  // 汽水只有 AAC 三档，128k 走 higher，其余音质一律给最高档
  if (type === '128k') {
    return sorted.find((item) => item.video_meta?.quality === 'higher') || sorted[sorted.length - 1]
  }
  return sorted[0]
}

const parseVideoModel = (raw) => {
  if (!raw) return null
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }
  return typeof raw === 'object' ? raw : null
}

const pad = (value, len) => String(value).padStart(len, '0')

const formatLrcTime = (ms) => {
  const safe = Math.max(0, Math.round(Number(ms) || 0))
  return `[${pad(Math.floor(safe / 60000), 2)}:${pad(Math.floor((safe % 60000) / 1000), 2)}.${pad(
    safe % 1000,
    3
  )}]`
}

// 汽水歌词 content 是 krc：`[行起始ms,行时长ms]<词偏移ms,词时长ms,0>词...`
// 词偏移相对行首，lx 的逐字格式是 `[mm:ss.mmm]<偏移,时长>词`，逐字行必须自己拼。
const SODA_LINE_RE = /^\[(\d+),(\d*)\](.*)$/
const SODA_WORD_RE = /<(\d+),(\d+)(?:,\d+)?>([^<]*)/g
// 与 plugins/lyricWord.ts 的标记保持一致：带这个前缀的歌词无视开关强制逐字
const FORCE_WORD_LYRIC_TAG = '[lx:force-word]'

const parseSodaLyric = (content) => {
  if (typeof content !== 'string' || !content.trim()) return null
  if (!/^\s*\[\d+,\d*\]/m.test(content)) return null

  const lyricLines = []
  const wordLines = []

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const matched = SODA_LINE_RE.exec(line)
    if (!matched) continue

    const lineStart = Number(matched[1])
    if (!Number.isFinite(lineStart)) continue
    const body = matched[3]

    const words = []
    SODA_WORD_RE.lastIndex = 0
    let wordMatched
    while ((wordMatched = SODA_WORD_RE.exec(body)) !== null) {
      // 歌词文本里如果混入尖括号会打断 <偏移,时长> 的解析，直接剔除
      const text = wordMatched[3].replace(/[<>]/g, '')
      if (!text) continue
      words.push({
        offset: Number(wordMatched[1]) || 0,
        duration: Number(wordMatched[2]) || 0,
        text,
      })
    }

    // 没有逐字标签的行（间奏提示、纯文本）只出整行歌词
    if (!words.length) {
      const text = body.replace(/<[^>]*>/g, '').trim()
      if (!text) continue
      lyricLines.push(`${formatLrcTime(lineStart)}${text}`)
      continue
    }

    words[0].text = words[0].text.replace(/^\s+/, '')
    words[words.length - 1].text = words[words.length - 1].text.replace(/\s+$/, '')

    const lineText = words.map((word) => word.text).join('').trim()
    if (!lineText) continue
    lyricLines.push(`${formatLrcTime(lineStart)}${lineText}`)

    const tokens = []
    for (let index = 0; index < words.length; index++) {
      const word = words[index]
      if (!word.text) continue
      const next = words[index + 1]
      const duration =
        word.duration > 0
          ? word.duration
          : next && next.offset > word.offset
            ? next.offset - word.offset
            : 200
      tokens.push(`<${Math.max(0, word.offset)},${duration}>${word.text}`)
    }
    if (tokens.length) wordLines.push(`${formatLrcTime(lineStart)}${tokens.join('')}`)
  }

  if (!lyricLines.length) return null
  return {
    lyric: lyricLines.join('\n'),
    // 汽水只提供 krc 逐字歌词，标记强制逐字，避免受“逐字歌词”开关影响
    lxlyric: wordLines.length ? `${FORCE_WORD_LYRIC_TAG}\n${wordLines.join('\n')}` : '',
  }
}

// lx 音质档 -> 官方档位名候选（按优先级）。atmos_plus 统一降级到 atmos。
const QUALITY_TO_OFFICIAL = {
  master: ['original'],
  atmos: ['spatial', 'atmos_plus'],
  hires: ['hi_res'],
  flac: ['lossless'],
  '320k': ['highest'],
  '128k': ['higher'],
}

const isPlain = (item) => {
  const enc = String(item?.encryption_method || '').toLowerCase()
  return enc === '' || enc === 'none'
}

// 从 fplay 全档里按 lx quality 选一档：同名优先明文，没有明文就用加密档（后续 cenc 解密）。
const pickQualityItem = (items, type) => {
  const names = QUALITY_TO_OFFICIAL[type] || []
  for (const name of names) {
    const same = items.filter((it) => it?.quality === name && (it.main_url || it.backup_url_1 || it.backup_url))
    if (!same.length) continue
    return same.find(isPlain) || same[0]
  }
  return null
}

// 把 fplay 全档（含 original 母带）拉成统一数组，供 getMusicUrl 选档。
const fetchAllQualityItems = async (trackId) => {
  const vid = await fetchVideoId(trackId)
  const ticket = await fetchVideoTicket(vid, { format_type: '6' })
  const [fplayList, masterTicket] = await Promise.all([
    fetchFplayList(ticket.fallbackApi, ticket.keySeed).catch(() => []),
    fetchVideoTicket(vid, { codec_type: '6', format_type: '0' }).catch(() => null),
  ])
  const items = [...fplayList, ...(masterTicket?.videoList || []), ...(ticket.videoList || [])]
  return { items, keySeed: ticket.keySeed }
}

// cenc 加密档：下载密文 -> 解密 -> 写缓存临时文件 -> 返回 file://。
// spade_a / key_seed 必须与音频来自同一次响应，所以这里现取现解。
const downloadAndDecrypt = async (encUrl, spadeA, ext, headers) => {
  const key = resolveKey({ spadeA })
  const cacheDir = RNFetchBlob.fs.dirs.CacheDir
  const nonce = `${Date.now()}_${Math.random().toString(36).slice(2)}`
  const encPath = `${cacheDir}/qs_cenc_enc_${nonce}.bin`
  const decPath = `${cacheDir}/qs_cenc_dec_${nonce}.${ext}`
  try {
    const t0 = Date.now()
    // 下载带超时，避免 VOD 直链挂起导致取流永久等待、播放界面卡死
    const res = await RNFetchBlob.config({
      path: encPath,
      fileCache: false,
      timeout: 20_000,
    }).fetch('GET', encUrl, headers)
    const encBuf = await RNFetchBlob.fs.readFile(res.path(), 'base64')
    log.warn(`cenc_download_done ms=${Date.now() - t0} bytes=${encBuf.length}`)
    const raw = new Uint8Array(Buffer.from(encBuf, 'base64'))
    // 异步分块解密，每 400 个样本让出主线程，避免 Hermes 上 UI 冻结
    let lastTick = 0
    const result = await decryptAudioAsync(
      raw,
      key,
      () => new Promise((resolve) => setTimeout(resolve, 0)),
      (done, total) => {
        if (Date.now() - lastTick >= 1500 || done === total) {
          lastTick = Date.now()
          log.warn(`cenc_decrypt_progress ${done}/${total} ms=${Date.now() - t0}`)
        }
      }
    )
    await RNFetchBlob.fs.writeFile(decPath, Buffer.from(result.buffer).toString('base64'), 'base64')
    await RNFetchBlob.fs.unlink(encPath).catch(() => {})
    return { url: `file://${decPath}`, ext: result.extension }
  } catch (err) {
    await RNFetchBlob.fs.unlink(encPath).catch(() => {})
    await RNFetchBlob.fs.unlink(decPath).catch(() => {})
    throw err
  }
}

export const getMusicUrl = (songInfo, type) => {
  const requestObj = {}
  requestObj.promise = (async () => {
    const trackId = resolveQsTrackId(songInfo)
    if (!trackId) throw new Error('汽水音乐缺少 track_id')

    let picked = null
    let keySeed = ''
    try {
      const all = await fetchAllQualityItems(trackId)
      picked = pickQualityItem(all.items, type)
      keySeed = all.keySeed
    } catch {
      picked = null
    }

    // fplay 全档不可用：回退 seo_track 的 m4a 三档（明文，无需解密）
    if (!picked) {
      const data = await fetchSeoTrack(trackId)
      const videoModel = parseVideoModel(data.track_player?.video_model)
      const fallback = selectVideo(videoModel?.video_list, type)
      const url = fallback?.main_url || fallback?.backup_url
      if (!url) {
        log.error(`url_extract_failed source=qs track_id=${trackId} reason=empty_result`)
        throw new Error('汽水音乐获取播放地址失败')
      }
      return { url, type, headers: { ...playHeaders } }
    }

    const meta = picked.video_meta || picked
    const encRaw = picked.main_url || picked.backup_url_1 || picked.backup_url
    const encUrl = decryptQsUrl(encRaw, keySeed)
    if (!encUrl.startsWith('http')) throw new Error('汽水音乐播放地址解密失败')

    // 明文档：直接返回直链
    if (isPlain(meta)) {
      return { url: encUrl, type, headers: { ...playHeaders } }
    }

    // 加密档：cenc 解密到本地临时文件
    const spadeA = picked.spade_a || meta.spade_a
    if (!spadeA) throw new Error('汽水加密档缺少 spade_a')
    const ext = meta.vtype === 'flac' ? 'flac' : 'm4a'
    const decrypted = await downloadAndDecrypt(encUrl, spadeA, ext, playHeaders)
    log.warn(`cenc_decrypted source=qs track_id=${trackId} quality=${type} ext=${decrypted.ext}`)
    return { url: decrypted.url, type, headers: { ...playHeaders } }
  })().catch((err) => {
    log.error(`load_url_failed source=qs stage=get_music_url reason=${err?.message || 'unknown'}`)
    throw err
  })
  return requestObj
}

export const getLyric = (songInfo) => {
  const requestObj = {}
  requestObj.promise = (async () => {
    const trackId = resolveQsTrackId(songInfo)
    if (!trackId) return { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
    const data = await fetchSeoTrack(trackId)
    const lyricData = data.lyric || {}
    const content = typeof lyricData.content === 'string' ? lyricData.content : ''
    const translated =
      typeof lyricData.translations?.cn === 'string' ? lyricData.translations.cn.trim() : ''

    const parsed = parseSodaLyric(content)
    if (parsed) {
      if (parsed.lxlyric) {
        // release 构建会移除 console.log，这里用 log.warn 才能落进搜索日志
        log.warn(
          `lyric_parse source=qs track_id=${trackId} type=${lyricData.type || 'krc'} lines=${
            parsed.lyric.split('\n').length
          } word_lines=${parsed.lxlyric.split('\n').length - 1}`
        )
      }
      return {
        lyric: parsed.lyric,
        tlyric: translated,
        rlyric: '',
        lxlyric: parsed.lxlyric,
      }
    }

    // type=lrc 或纯文本歌词（无逐字标签）直接透传
    if (content.trim()) {
      return { lyric: content.trim(), tlyric: translated, rlyric: '', lxlyric: '' }
    }

    log.warn(`lyric_empty source=qs track_id=${trackId} type=${lyricData.type || 'none'}`)
    return { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
  })().catch((err) => {
    log.warn(`lyric_fetch_failed source=qs reason=${err?.message || 'unknown'}`)
    return { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
  })
  return requestObj
}

// 汽水搜索接口不返回文件体积，下载弹窗打开时用官方接口 / seo_track 补真实大小。
const VIDEO_META_QUALITY = {
  highest: '320k',
  higher: '128k',
}

const readVideoMeta = (raw) => {
  if (!raw) return null
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }
  return typeof raw === 'object' ? raw : null
}

// 官方接口数据源：seo_track 拿 vid → 火山 video/url 拿档位/码率/大小，免登录。
// 只用于「查大小 / 展示档位」，播放取流仍保持插件优先 + 内置兜底，不受影响。
const VIDEO_URL_API = 'https://api-vehicle.volcengine.com/v1/video/url'
const TICKET_UA = 'okhttp/3.12.13'
const ticketHeaders = { 'User-Agent': TICKET_UA, Accept: 'application/json' }
// fplay 全档参数：vquality=8 + stream_type=all + codec_type=5 才会吐出 lossless/flac、
// hi_res、spatial 等全部档位；缺一就只有 m4a 三档。
const FPLAY_OVERRIDES = { vquality: '8', stream_type: 'all', codec_type: '5' }
const videoUrlCache = new Map()

// 官方 quality 字段 -> lx 音质档位。
// original=wav 母带(24bit/48kHz)；lossless=flac 无损；hires=hi_res；atmos=spatial；
// highest≈257kbps 视作 320k；higher≈129kbps 视作 128k；medium≈65kbps 低码率不映射。
// atmos_plus 统一降级成 atmos；192k 是 B 站专用档位，汽水没有，不映射。
const OFFICIAL_QUALITY = {
  original: 'master',
  lossless: 'flac',
  hi_res: 'hires',
  spatial: 'atmos',
  atmos_plus: 'atmos',
  highest: '320k',
  higher: '128k',
}

// 下载/播放切换界面的档位展示顺序（与 core/music/utils QUALITY_RANK 一致，去掉 192k）
const QS_DISPLAY_ORDER = ['master', 'atmos', 'hires', 'flac', '320k', '128k']

// 从 seo_track 拿 vid（video/url 接口要的是 vid，不是 track_id）
const fetchVideoId = async (trackId) => {
  const data = await fetchSeoTrack(trackId)
  const vid = data?.seo_track?.track?.vid
  if (!vid) throw new Error('汽水未返回 vid')
  return vid
}

// 官方 video/url 取票：拿 fallback_api(video/fplay 地址) + key_seed + video_model。
// ticket 本身带 m4a 三档；fallback_api 是拿全档位（含 lossless/flac）的钥匙。
const fetchVideoTicket = (vid, params) => {
  const key = `ticket|${vid}|${JSON.stringify(params)}`
  const cached = videoUrlCache.get(key)
  if (cached && cached.expire > Date.now()) return Promise.resolve(cached.data)
  return httpFetch(VIDEO_URL_API, {
    headers: ticketHeaders,
    params: { video_id: vid, ...params },
    timeout: 20000,
  }).promise.then(({ body }) => {
    const data = typeof body === 'string' ? JSON.parse(body) : body
    log.warn(
      `official_ticket_ok vid=${vid} errno=${data?.errno} params=${JSON.stringify(
        params
      )} fallback=${!!data?.data?.fallback_api}`
    )
    if (data?.errno) throw new Error('video/url errno=' + data.errno)
    let model = data?.data?.video_model
    if (typeof model === 'string') {
      try {
        model = JSON.parse(model)
      } catch {
        model = null
      }
    }
    const rawList = model?.video_list || data?.data?.video_list || []
    const videoList = Array.isArray(rawList) ? rawList : Object.values(rawList)
    const result = {
      fallbackApi: data?.data?.fallback_api || model?.fallback_api || '',
      keySeed: data?.data?.key_seed || model?.key_seed || '',
      videoList,
    }
    if (videoUrlCache.size >= CACHE_MAX) videoUrlCache.clear()
    videoUrlCache.set(key, { expire: Date.now() + CACHE_TTL, data: result })
    return result
  })
}

// 手动拆 query：Hermes 引擎里 URL.searchParams 支持不完整，直接用字符串拆分更稳。
const parseQuery = (url) => {
  const params = {}
  const i = url.indexOf('?')
  if (i < 0) return { base: url, params }
  const base = url.slice(0, i)
  for (const pair of url.slice(i + 1).split('&')) {
    if (!pair) continue
    const eq = pair.indexOf('=')
    const k = eq < 0 ? pair : pair.slice(0, eq)
    const v = eq < 0 ? '' : pair.slice(eq + 1)
    try {
      params[decodeURIComponent(k)] = decodeURIComponent(v)
    } catch {
      params[k] = v
    }
  }
  return { base, params }
}

// fplay 全档接口：把 fallback_api 的 query 拆出来，注入全档参数后重新请求。
// 返回 { video_N: {...} } 或数组，统一转成数组。
const fetchFplayList = (fallbackApi, keySeed) => {
  if (!fallbackApi) {
    log.warn(`official_fplay_skip reason=empty_fallback`)
    return Promise.resolve([])
  }
  const { base, params } = parseQuery(fallbackApi)
  // 关键：去掉 force_fids（否则只返回默认三档），写入 key_seed 与全档参数
  delete params.force_fids
  params.key_seed = keySeed
  Object.assign(params, FPLAY_OVERRIDES)
  const key = `fplay|${base}|${JSON.stringify(params)}`
  const cached = videoUrlCache.get(key)
  if (cached && cached.expire > Date.now()) return Promise.resolve(cached.data)

  return httpFetch(base, {
    headers: ticketHeaders,
    params,
    timeout: 20000,
  }).promise.then(({ body }) => {
    const data = typeof body === 'string' ? JSON.parse(body) : body
    const listObj = data?.video_info?.data?.video_list || data?.data?.video_list || {}
    const list = Array.isArray(listObj) ? listObj : Object.values(listObj)
    const result = Array.isArray(list) ? list : []
    log.warn(
      `official_fplay_ok code=${data?.code} count=${result.length} base=${base.slice(-40)}`
    )
    if (videoUrlCache.size >= CACHE_MAX) videoUrlCache.clear()
    videoUrlCache.set(key, { expire: Date.now() + CACHE_TTL, data: result })
    return result
  })
}

// 从官方档位结果提取「明文档位 -> 真实字节数」。
// item 的元数据可能在 video_meta 子对象里，也可能直接在顶层。
const sizesFromOfficial = (lists) => {
  // 同名档位会同时有明文/加密两份（如 lossless flac 明文 + mp4 加密、highest m4a 两份）。
  // 加密档 size 通常略大但不可直解，优先取明文。
  const candidates = {}
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const item of list || []) {
      const meta = item?.video_meta || item
      const quality = OFFICIAL_QUALITY[meta?.quality]
      const size = Number(meta?.size)
      if (!quality || !Number.isFinite(size) || size <= 0) continue
      const enc = String(meta?.encryption_method || '').toLowerCase()
      const encrypted = enc !== '' && enc !== 'none'
      if (!candidates[quality] || (!encrypted && candidates[quality].encrypted)) {
        candidates[quality] = { size, encrypted }
      }
    }
  }
  const sizes = {}
  for (const [quality, item] of Object.entries(candidates)) sizes[quality] = item.size
  return sizes
}

// 一次拉取官方全部明文档位的真实大小：
// video/url 取票 → fplay 全档(lossless/flac、hi_res、spatial、加密/明文 m4a) + codec_type=6 母带(original wav)  →
// 同名明文/加密取较大值，只保留 OFFICIAL_QUALITY 映射到的明文档。
const fetchOfficialSizes = async (trackId) => {
  let vid
  try {
    vid = await fetchVideoId(trackId)
  } catch (err) {
    log.warn(`official_sizes_fail stage=vid track_id=${trackId} reason=${err?.message}`)
    throw err
  }
  let ticket
  try {
    ticket = await fetchVideoTicket(vid, { format_type: '6' })
  } catch (err) {
    log.warn(`official_sizes_fail stage=ticket track_id=${trackId} reason=${err?.message}`)
    throw err
  }
  const [fplayList, masterTicket] = await Promise.all([
    fetchFplayList(ticket.fallbackApi, ticket.keySeed).catch((err) => {
      log.warn(`official_sizes_fail stage=fplay track_id=${trackId} reason=${err?.message}`)
      return []
    }),
    // 母带 original wav 来自 codec_type=6 的 video_model
    fetchVideoTicket(vid, { codec_type: '6', format_type: '0' }).catch((err) => {
      log.warn(`official_sizes_fail stage=master track_id=${trackId} reason=${err?.message}`)
      return null
    }),
  ])
  const sizes = sizesFromOfficial([fplayList, masterTicket?.videoList || [], ticket.videoList])
  log.warn(
    `official_sizes_done track_id=${trackId} fplay=${fplayList.length} master=${
      masterTicket?.videoList?.length || 0
    } ticket=${ticket.videoList.length} mapped=${Object.keys(sizes).join(',')}`
  )
  return sizes
}

// 从 seo_track 提取体积（官方 video/url 不可用时的兜底）
const sizesFromSeoTrack = (data) => {
  const videoModel = parseVideoModel(data.track_player?.video_model)
  const videos = Array.isArray(videoModel?.video_list) ? videoModel.video_list : []
  const sizes = {}
  for (const video of videos) {
    const meta = readVideoMeta(video?.video_meta)
    const quality = VIDEO_META_QUALITY[meta?.quality]
    const size = Number(meta?.size)
    if (!quality || !Number.isFinite(size) || size <= 0) continue
    if (!sizes[quality] || size > sizes[quality]) sizes[quality] = size
  }
  return sizes
}

// 查询这首歌「实际拥有」的明文档位及真实体积：{ [quality]: { size: 'x MB' } }
// 以官方 video/url 明文档位为准，失败回退 seo_track（仅 128k/320k）。
// 下载弹窗和播放切换音质都用它重建列表——歌曲没有的档位一律不展示。
// 返回 null 表示没查到任何档位，调用方应保留原列表。
export const fetchActualQualities = async (musicInfo) => {
  const trackId = resolveQsTrackId(musicInfo)
  if (!trackId) return null

  let sizes = null
  try {
    sizes = await fetchOfficialSizes(trackId)
  } catch {
    sizes = null
  }
  if (!sizes || !Object.keys(sizes).length) {
    try {
      const data = await fetchSeoTrack(trackId)
      sizes = sizesFromSeoTrack(data)
    } catch {
      sizes = null
    }
  }
  if (!sizes || !Object.keys(sizes).length) return null

  const result = {}
  for (const [type, size] of Object.entries(sizes)) {
    result[type] = { size: sizeFormate(size) }
  }
  log.warn(
    `actual_qualities source=qs track_id=${trackId} ${Object.entries(sizes)
      .map(([type, size]) => `${type}=${sizeFormate(size)}`)
      .join(' ')}`
  )
  return result
}

// 兼容旧引用
export const fetchGatewayQualities = fetchActualQualities

export const fetchAndApplyDetailedQuality = async (musicInfo, force = false) => {
  // 插件接管时实际取的是上游文件（QQ 等），汽水体积对不上，默认不拿来填。
  // force=true 用于「只展示汽水档位参考体积」的场景（下载弹窗、音源测试）。
  if (!force && /^user_api/.test(getConfiguredUserApiId('qs'))) return musicInfo

  const actual = await fetchActualQualities(musicInfo)
  if (!actual) return musicInfo

  // 按实际档位重建，不再保留搜索接口硬编码的档位——
  // 那些档位这首歌可能根本没有，只是体积为空（如无 FLAC 的曲目显示 FLAC）。
  const qualitys = QS_DISPLAY_ORDER.filter((type) => actual[type]).map((type) => ({
    type,
    size: actual[type].size,
  }))
  const _qualitys = {}
  for (const type of QS_DISPLAY_ORDER) {
    if (actual[type]) _qualitys[type] = actual[type]
  }
  if (!qualitys.length) return musicInfo

  return {
    ...musicInfo,
    meta: { ...musicInfo.meta, qualitys, _qualitys },
  }
}

export const getPic = (songInfo) => {
  const requestObj = {}
  requestObj.promise = Promise.resolve(songInfo?.img || songInfo?.meta?.picUrl || '')
  return requestObj
}
export const getMusicDetailPageUrl = (songInfo) => {
  const trackId = resolveQsTrackId(songInfo)
  return trackId ? `https://music.douyin.com/qishui/share/track?track_id=${trackId}` : ''
}
