import { httpFetch } from '../../request'
import { sizeFormate } from '../../index'
import { getConfiguredUserApiId } from '@/core/userApi'
import { searchLog } from '@/utils/searchLog'

const log = searchLog

const DETAIL_URL = 'https://api.qishui.com/luna/h5/seo_track'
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

const fetchSeoTrack = (trackId) => {
  const now = Date.now()
  const cached = trackCache.get(trackId)
  if (cached && cached.expire > now) return Promise.resolve(cached.data)

  return httpFetch(DETAIL_URL, {
    headers: detailHeaders,
    params: { track_id: trackId },
    timeout: 20000,
  }).promise.then(({ body }) => {
    const data = typeof body === 'string' ? JSON.parse(body) : body
    // 有的曲目只有歌词没有播放信息，歌词请求不能因为缺 track_player 直接失败
    if (!data || typeof data !== 'object' || (!data.track_player && !data.lyric?.content)) {
      throw new Error('汽水音乐未返回播放信息')
    }
    if (trackCache.size >= CACHE_MAX) trackCache.clear()
    trackCache.set(trackId, { expire: now + CACHE_TTL, data })
    return data
  })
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

export const getMusicUrl = (songInfo, type) => {
  const requestObj = {}
  requestObj.promise = (async () => {
    const trackId = resolveQsTrackId(songInfo)
    if (!trackId) throw new Error('汽水音乐缺少 track_id')

    const data = await fetchSeoTrack(trackId)
    const videoModel = parseVideoModel(data.track_player?.video_model)
    const video = selectVideo(videoModel?.video_list, type)
    const url = video?.main_url || video?.backup_url

    if (!url) {
      log.error(`url_extract_failed source=qs track_id=${trackId} reason=empty_result`)
      throw new Error('汽水音乐获取播放地址失败')
    }

    return { url, type, headers: { ...playHeaders } }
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

// 汽水搜索接口不返回文件体积，下载弹窗打开时用网关 / seo_track 补真实大小。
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

// 内置取流网关：一次请求返回所有档位的真实 size / 码率 / 容器 / 是否可直解。
// 只用于「查大小 / 展示档位」，播放取流仍保持插件优先 + 内置兜底，不受影响。
const GATEWAY_URL = 'http://molan.guoyue2010.cn/qishui2.php'
const GATEWAY_HEADERS = { 'User-Agent': UA, 'key': 'molan', Accept: 'application/json' }
const gatewayCache = new Map()
const GATEWAY_CACHE_TTL = 5 * 60 * 1000

// 网关稳定编号 -> lx 音质档位。只映射明文档（playable=true），加密档不用。
// Q01 的 vtype 在 wav/flac 之间浮动，但 quality 恒为 original，一律当母带。
const GATEWAY_CODE_QUALITY = {
  Q01: 'master', // original · wav/flac · 明文（母带）
  Q02: 'flac', // lossless · flac · 明文
  Q06: '320k', // highest · m4a · 明文
  Q08: '128k', // higher · m4a · 明文
  Q10: '192k', // medium · m4a · 明文
}

// 下载/播放切换界面的档位展示顺序（与 core/music/utils QUALITY_RANK 一致，去掉加密档）
const QS_DISPLAY_ORDER = ['master', 'hires', 'flac', '320k', '192k', '128k']

const fetchGatewayDetail = (trackId) => {
  const cached = gatewayCache.get(trackId)
  if (cached && cached.expire > Date.now()) return Promise.resolve(cached.data)
  return httpFetch(GATEWAY_URL, {
    headers: GATEWAY_HEADERS,
    params: { quality: 'best', id: trackId },
    timeout: 15000,
  }).promise.then(({ body }) => {
    const data = typeof body === 'string' ? JSON.parse(body) : body
    if (!data || data.code !== 0 || !data.data?.qualities) throw new Error('网关未返回档位')
    if (gatewayCache.size >= CACHE_MAX) gatewayCache.clear()
    gatewayCache.set(trackId, { expire: Date.now() + GATEWAY_CACHE_TTL, data: data.data })
    return data.data
  })
}

// 从网关数据提取「明文档位 -> 真实字节数」，用于下载弹窗展示
const sizesFromGateway = (gatewayData) => {
  const sizes = {}
  for (const item of gatewayData.qualities || []) {
    if (item.playable === false) continue // 跳过加密档
    const quality = GATEWAY_CODE_QUALITY[item.code]
    const size = Number(item.size)
    if (!quality || !Number.isFinite(size) || size <= 0) continue
    if (!sizes[quality] || size > sizes[quality]) sizes[quality] = size
  }
  return sizes
}

// 从 seo_track 提取体积（网关不可用时的兜底）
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
// 以网关 playable 明文为准，网关失败回退 seo_track（仅 128k/320k）。
// 下载弹窗和播放切换音质都用它重建列表——歌曲没有的档位一律不展示。
// 返回 null 表示没查到任何档位，调用方应保留原列表。
export const fetchActualQualities = async (musicInfo) => {
  const trackId = resolveQsTrackId(musicInfo)
  if (!trackId) return null

  let sizes = null
  try {
    const data = await fetchGatewayDetail(trackId)
    sizes = sizesFromGateway(data)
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
