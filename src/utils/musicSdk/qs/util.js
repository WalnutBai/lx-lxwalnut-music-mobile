/**
 * 汽水音乐 SDK —— 工具模块
 *
 * 汽水接口可能返回普通 MP4，也可能返回带 PlayAuth 的加密音频：
 * 无 PlayAuth 时直接交给播放器；有 PlayAuth 时由 SodaDecrypt 解密。
 */

import { httpFetch } from '../../request'
import { temporaryDirectoryPath, downloadFile } from '../../fs'
import RNFetchBlob from 'rn-fetch-blob'
import { NativeModules } from 'react-native'
const qsAudioDurationCache = new Map()

export const setQsAudioDuration = (trackId, duration) => {
  if (trackId && duration > 0) qsAudioDurationCache.set(String(trackId), duration)
}

export const getQsAudioDuration = (trackId) => qsAudioDurationCache.get(String(trackId)) || 0

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36'
const ANDROID_SEARCH_UA =
  'com.luna.music/100198030 (Linux; U; Android 15; zh_CN_#Hans; ABR-AL80; Build/V417IR;tt-ok/3.12.13.19)'
const WEB_PARAMS = 'aid=386088&device_platform=web&channel=pc_web'
const ANDROID_SEARCH_PARAMS = {
  device_platform: 'android',
  os: 'android',
  ssmix: 'a',
  cdid: '46556f98-1720-4248-83da-62b74b60b46a',
  channel: 'xiaomi_8478_64',
  app_name: 'luna',
  version_code: '100198030',
  version_name: '19.8.0',
  manifest_version_code: '100198030',
  update_version_code: '100198030',
  resolution: '1080*1920',
  dpi: '480',
  device_type: 'ABR-AL80',
  device_brand: 'HUAWEI',
  language: 'zh',
  os_api: '35',
  os_version: '15',
  ac: 'wifi',
  device_model: 'ABR-AL80',
  save_power: '0',
  font_size: '1.00',
  luna_first_launch_apk_type: 'normal_apk',
  diversion_channel_name: 'xiaomi_8478_64',
  is_car_play: '0',
  battery: '0.99',
  network_speed: '10156',
  hybrid_version_code: '100198030',
  tz_name: 'Asia/Shanghai',
  tz_offset: '28800',
  luna_register_time: '1784311292',
  diversion_category_level_two: 'Xiaomi%E5%95%86%E5%BA%97-%E8%87%AA%E7%84%B6',
  package: 'com.luna.music',
  charge: '0',
  luna_apk_type: 'normal_apk',
  output_device_type: 'Phone',
  volume: '1.00',
  brightness: '0.08',
  need_personal_recommend: '1',
  is_teen_mode: '0',
  sim_region: 'cn',
  diversion_category_level_one: '%E5%8E%82%E5%95%86%E5%BA%97-%E8%87%AA%E7%84%B6',
  android_device_type: 'default',
  iid: '2204957404569386',
  device_id: '2204957404565290',
}
// url_player_info(点播) 用的 UA（抖音点播签名接口要求）
const VOD_UA = 'LunaPC/3.4.0(388267242)'

// 我们的音质类型 -> 汽水 PlayInfoList.Quality 取值
// 汽水实际可选：hi_res / spatial / medium / higher / highest
const QUALITY_MAP = {
  master: 'hi_res',
  flac: 'hi_res',
  hires: 'hi_res',
  atmos: 'spatial',
  atmos_plus: 'spatial',
  spatial: 'spatial',
  highest: 'highest',
  higher: 'higher',
  '320k': 'highest',
  '128k': 'medium',
  standard: 'medium',
  medium: 'medium',
}

export const qsApiGet = (path, params = {}) => {
  const allParams = new URLSearchParams({
    ...Object.fromEntries(WEB_PARAMS.split('&').map((p) => p.split('='))),
    ...params,
  })
  const url = `https://api.qishui.com${path}?${allParams}`
  console.error('[QS Search] request', { path, params, url })
  const req = httpFetch(url, { method: 'get', headers: { 'User-Agent': WEB_UA } })
  return req.promise.then(({ body, statusCode, headers }) => {
    const bodyType = Array.isArray(body) ? 'array' : typeof body
    const bodyText = typeof body === 'string' ? body : JSON.stringify(body ?? '')
    const headerMap = headers || {}
    console.error('[QS Search] response', {
      path,
      statusCode,
      bodyType,
      bodyLength: bodyText.length,
      bodyKeys: body && typeof body === 'object' ? Object.keys(body) : [],
      contentLength: headerMap['content-length'] || headerMap['Content-Length'] || '',
      server: headerMap.server || '',
      requestId: headerMap['x-tt-logid'] || '',
    })
    if (statusCode !== 200) throw new Error(`qs: request failed (${statusCode})`)
    if (!body || (typeof body === 'string' && body.trim() === '')) {
      throw new Error(`qs: search endpoint returned empty body (status=${statusCode})`)
    }
    return body
  })
}

export const qsAndroidSearch = (keyword, cursor, count) => {
  const params = new URLSearchParams({
    ...ANDROID_SEARCH_PARAMS,
    aid: '386088',
    q: keyword,
    cursor: String(cursor),
    count: String(count),
    _rticket: String(Date.now()),
  })
  const url = `https://api.qishui.com/luna/search/track?${params}`
  console.error('[QS Search] android request', { keyword, cursor, count, url })
  const req = httpFetch(url, {
    method: 'get',
    headers: {
      'User-Agent': ANDROID_SEARCH_UA,
      'Content-Type': 'application/json; charset=UTF-8',
    },
  })
  return req.promise.then(({ body, statusCode, headers }) => {
    const bodyText = typeof body === 'string' ? body : JSON.stringify(body ?? '')
    const headerMap = headers || {}
    console.error('[QS Search] android response', {
      statusCode,
      bodyType: Array.isArray(body) ? 'array' : typeof body,
      bodyLength: bodyText.length,
      bodyKeys: body && typeof body === 'object' ? Object.keys(body) : [],
      contentLength: headerMap['content-length'] || headerMap['Content-Length'] || '',
      requestId: headerMap['x-tt-logid'] || '',
    })
    if (statusCode !== 200) throw new Error(`qs: android search request failed (${statusCode})`)
    if (!body || (typeof body === 'string' && body.trim() === '')) {
      throw new Error(`qs: android search returned empty body (status=${statusCode})`)
    }
    return body
  })
}

const getSeoTrackDetail = async (trackId) => {
  const params = new URLSearchParams({ track_id: String(trackId), device_platform: 'web' })
  const url = `https://beta-luna.douyin.com/luna/h5/seo_track?${params}`
  console.error('[QS Detail] SEO request', { trackId: String(trackId), url })
  const req = httpFetch(url, { method: 'get', headers: { 'User-Agent': WEB_UA } })
  const { body, statusCode, headers } = await req.promise
  const bodyText = typeof body === 'string' ? body : JSON.stringify(body ?? '')
  console.error('[QS Detail] SEO response', {
    trackId: String(trackId),
    statusCode,
    bodyLength: bodyText.length,
    bodyKeys: body && typeof body === 'object' ? Object.keys(body) : [],
    contentLength: headers?.['content-length'] || '',
  })
  if (statusCode !== 200 || !body) throw new Error(`qs: SEO detail failed (${statusCode})`)
  return body
}

// 拉取 url_player_info（点播签名接口），解析出各音质播放信息与密钥
const fetchPlayInfoList = async (urlPlayerInfo) => {
  const { body } = await httpFetch(urlPlayerInfo, { headers: { 'User-Agent': VOD_UA } }).promise
  const list = body?.Result?.Data?.PlayInfoList || []
  return list
}

// 给歌词/详情用：返回歌词、封面、以及默认（列表首个）音质链接与密钥
export const getTrackDetail = async (trackId) => {
  const data = await getSeoTrackDetail(trackId)
  const seoTrack = data?.seo_track?.track || data?.track || {}
  const lyricContent = data?.lyric?.content || ''
  const translatedContent = data?.translated_lyric?.content || ''
  const artists = (seoTrack.artists || [])
    .map((artist) => artist.name)
    .filter(Boolean)
    .join(' / ')
  const coverUrl = buildCoverUrl(seoTrack.album?.url_cover)
  const urlPlayerInfo = data?.track_player?.url_player_info
  let audioUrl = ''
  let playAuth = ''
  if (urlPlayerInfo) {
    try {
      const list = await fetchPlayInfoList(urlPlayerInfo)
      if (list[0]) {
        audioUrl = list[0].MainPlayUrl || list[0].BackupPlayUrl
        playAuth = typeof list[0].PlayAuth === 'string' ? list[0].PlayAuth : ''
      }
    } catch (error) {
      console.error('[QS Detail] player info failed', error?.message || String(error))
    }
  }
  return {
    trackId: seoTrack.id || trackId,
    name: seoTrack.name || '',
    singer: artists || '未知歌手',
    album: seoTrack.album?.name || '',
    duration: seoTrack.duration || 0,
    cover: coverUrl,
    lyric: lyricContent,
    translated: translatedContent,
    audioUrl,
    playAuth,
  }
}

// 按音质选择播放信息（含解密密钥 PlayAuth）。供 getMusicUrl 调用。
export const getQsPlayInfo = async (trackId, type) => {
  const data = await getSeoTrackDetail(trackId)
  const urlPlayerInfo = data?.track_player?.url_player_info
  if (!urlPlayerInfo) throw new Error('qs: 无播放信息')
  const list = await fetchPlayInfoList(urlPlayerInfo)
  if (!list.length) throw new Error('qs: 播放列表为空')

  const want = QUALITY_MAP[type] || 'highest'
  const entry = list.find((item) => item.Quality === want) || list[0]
  const mainUrl = entry.MainPlayUrl || ''
  const backupUrl = entry.BackupPlayUrl || ''
  const url = mainUrl || backupUrl
  if (!url) throw new Error('qs: 未找到音频链接')
  console.log('[QS 原始播放URL]', {
    trackId: String(trackId),
    requestedQuality: type || '',
    actualQuality: entry.Quality || '',
    url,
    urlType: mainUrl ? 'MainPlayUrl' : 'BackupPlayUrl',
    hasPlayAuth: typeof entry.PlayAuth === 'string' && entry.PlayAuth.length > 0,
  })
  const duration = Number(entry.Duration) || 0
  setQsAudioDuration(trackId, duration)
  return {
    url,
    playAuth: typeof entry.PlayAuth === 'string' ? entry.PlayAuth : '',
    quality: entry.Quality,
    duration,
  }
}

/**
 * 下载汽水音频；明文音频直接返回，加密音频才调用原生解密。
 * 按 trackId 缓存：同一首歌命中后秒开，不再重复下载/解密。
 */
export const downloadAndDecrypt = async (url, playAuth, trackId) => {
  const encPath = `${temporaryDirectoryPath}/qs_${trackId}.m4a`
  const decPath = `${temporaryDirectoryPath}/qs_dec_${trackId}.m4a`

  // 命中解密缓存：同一首歌已解密过，直接返回，避免重复下载+解密
  const cached = await RNFetchBlob.fs.exists(decPath).catch(() => false)
  if (cached) {
    console.log('[qs/util] ✅ 命中缓存（秒开）', trackId)
    return `file://${decPath}`
  }

  if (!(await RNFetchBlob.fs.exists(encPath).catch(() => false))) {
    await downloadFile(url, encPath, {
      headers: { 'User-Agent': WEB_UA },
    }).promise
  }

  // 当前接口返回普通 MP4 时不提供 PlayAuth；此时文件可直接交给播放器。
  if (!playAuth) {
    console.log('[qs/util] ✅ 明文音频，跳过解密', trackId)
    return `file://${encPath}`
  }

  console.log('[qs/util] ⬇️ 加密音频，下载 + 原生解密', trackId)
  const outPath = await NativeModules.SodaDecrypt.decryptSodaAudio(
    String(encPath),
    String(playAuth),
    String(decPath)
  )
  await RNFetchBlob.fs.unlink(encPath).catch(() => {})
  return `file://${outPath}`
}

function buildCoverUrl(image) {
  if (!image?.urls?.length) return ''
  const base = image.urls.find(Boolean) || ''
  if (!base || !image.uri) return base
  return `${base}${base.endsWith('/') ? '' : '/'}${image.uri}~${image.template_prefix}-crop-center:720:720.jpg`
}
