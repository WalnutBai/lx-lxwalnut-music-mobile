import RNFetchBlob from 'rn-fetch-blob'
import { httpFetch } from '@/utils/request'
import settingState from '@/store/setting/state'
import { log } from '@/utils/log'
import { probeAmAudio, processAmAudio } from '@/utils/nativeModules/amDecrypt'
import {
  getBuiltinAmPrefetchTemplate,
  getBuiltinAmTemplate,
  getBuiltinAmUrl,
  isBuiltinAmEnabled,
} from './amBuiltin'
import type { UserApiAmMeta } from './userApi'
import { parseAttributeList, resolveUrl, parseMediaPlaylist, type AmMediaPlaylist } from './amPlaylist'

/**
 * 聆澜音源（新澜音乐服务）。
 *
 * 仅内置「AM 取流」这一条链路：用户自行购买并在设置页填写 CERU_KEY，
 * App 不内置、不上传任何密钥。接口与聆澜 LX 插件保持一致：
 *   GET  {API_BASE}/music/url?source=am&songId=...&quality=...
 *   POST {API_BASE}/music/key  {source:"am", musicId, uri}
 * Header: X-API-Key
 *
 * Apple Music 返回的是 FairPlay(SAMPLE-AES) 加密的 HLS fMP4：
 * 这里按 master/media m3u8 选出档位 -> 下载整段 fMP4 -> 取两把解密模板
 * （首段预取模板 + 歌曲模板）-> 原生 Rust 解密并重封装为可拖动的 m4a。
 */
export const LINGLAN_API_BASE = 'https://source.shiqianjiang.cn/api'

export const getLinglanApiBase = (): string =>
  String(settingState.setting['common.linglanApiUrl'] ?? LINGLAN_API_BASE)
    .trim()
    .replace(/\/+$/, '')

const getLinglanEndpoint = (path: string): string => `${getLinglanApiBase()}${path}`

// Apple Music 全部可用档位一次性展示，实际能否取流以密钥权限为准。
export const LINGLAN_AM_QUALITYS: LX.Quality[] = ['128k', '320k', 'flac', 'hires', 'atmos']

const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36'

interface LinglanMusicUrlBody {
  code?: number | string
  message?: string
  url?: string
  keyEndpoint?: string
  codec?: string
  kind?: string
  adamId?: string
}

export interface LinglanMusicUrlResult {
  url: string
  type: LX.Quality
  amMeta: UserApiAmMeta
}

interface HlsVariant {
  attrs: Record<string, string>
  uri: string
  codec: string
}


export const getLinglanApiKey = (): string =>
  String(settingState.setting['common.linglanApiKey'] ?? '').trim()

export const isLinglanEnabled = (): boolean =>
  settingState.setting['common.linglanApiEnabled'] !== false && getLinglanApiKey().length > 0

const linglanHeaders = (apiKey: string) => ({
  'Content-Type': 'application/json',
  'X-API-Key': apiKey,
  'User-Agent': 'lx-music-mobile/linglan',
})

export const getLinglanMusicUrl = async (
  songInfo: LX.Music.MusicInfo,
  quality: LX.Quality
): Promise<LinglanMusicUrlResult> => {
  const apiKey = getLinglanApiKey()
  if (!isLinglanEnabled()) throw new Error('聆澜 API 未启用或未配置 Key')

  const songId = String(
    (songInfo as any)?.songmid ?? (songInfo as any)?.id ?? (songInfo as any)?.meta?.songId ?? ''
  ).trim()
  if (!songId) throw new Error('歌曲 ID 不存在')

  const { body, statusCode } = await httpFetch(getLinglanEndpoint('/music/url'), {
    params: { source: 'am', songId, quality },
    headers: linglanHeaders(apiKey),
    timeout: 20000,
  }).promise

  const response = (body ?? {}) as LinglanMusicUrlBody & { data?: LinglanMusicUrlBody }
  const data = response.data && typeof response.data === 'object' ? response.data : response
  const code = Number(response.code ?? data.code ?? statusCode)
  if (!body || Number.isNaN(code)) {
    throw new Error(`聆澜 API 响应异常 (${statusCode})`)
  }
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(data.message || `聆澜 API 响应异常 (${statusCode})`)
  }
  if (code !== 0 && code !== 200) {
    switch (code) {
      case 403:
        throw new Error('聆澜 API Key 权限不足或已失效')
      case 429:
        throw new Error('请求过速，请稍后再试')
      default:
        throw new Error(data.message || `聆澜 API 错误: ${code}`)
    }
  }
  if (typeof data.url !== 'string' || !/^https?:\/\//.test(data.url)) {
    throw new Error('聆澜 API 未返回有效播放地址')
  }

  return {
    url: data.url,
    type: quality,
    amMeta: {
      keyEndpoint: data.keyEndpoint,
      codec: data.codec,
      kind: data.kind,
      adamId: data.adamId,
    },
  }
}

// ---------------------------------------------------------------------------
// HLS / 解密模板
// ---------------------------------------------------------------------------

const fetchText = async (url: string): Promise<string> => {
  const { body, statusCode } = await httpFetch(url, {
    headers: { 'User-Agent': WEB_UA, Accept: '*/*' },
    timeout: 20000,
    skipBusinessCheck: true,
  }).promise
  if (statusCode < 200 || statusCode >= 300 || typeof body !== 'string') {
    throw new Error(`获取 Apple 播放列表失败 (${statusCode})`)
  }
  return body
}

const parseVariants = (text: string, baseUrl: string): HlsVariant[] => {
  const lines = text.split('\n').map((line) => line.trim())
  const variants: HlsVariant[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue
    const attrs = parseAttributeList(line.slice('#EXT-X-STREAM-INF:'.length))
    let uri = ''
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j]
      if (!next || next.startsWith('#')) continue
      uri = next
      break
    }
    if (!uri) continue
    variants.push({
      attrs,
      uri: resolveUrl(baseUrl, uri),
      codec: String(attrs.CODECS ?? '').toLowerCase(),
    })
  }
  return variants
}

const bandwidthOf = (variant: HlsVariant): number =>
  Number(variant.attrs.BANDWIDTH ?? variant.attrs['AVERAGE-BANDWIDTH'] ?? 0) || 0

const pickVariant = (variants: HlsVariant[], quality: LX.Quality): HlsVariant | null => {
  if (!variants.length) return null
  const normal = (variant: HlsVariant) => {
    const audio = String(variant.attrs.AUDIO ?? '').toLowerCase()
    return !audio.includes('binaural') && !audio.includes('downmix')
  }
  const highest = (list: HlsVariant[]) =>
    list.slice().sort((a, b) => bandwidthOf(b) - bandwidthOf(a))[0] ?? null
  const aac = variants.filter((v) => v.codec.includes('mp4a.40.2') && normal(v))

  if (quality === 'atmos') {
    return highest(variants.filter((v) => v.codec.includes('ec-3'))) ?? highest(aac)
  }
  if (quality === 'flac' || quality === 'hires') {
    return highest(variants.filter((v) => v.codec.includes('alac'))) ?? highest(aac)
  }
  if (quality === '320k') {
    const exact = aac.filter(
      (v) => String(v.attrs.AUDIO ?? '').toLowerCase() === 'audio-stereo-256'
    )
    if (exact.length) return exact[0]
    return highest(aac.filter((v) => bandwidthOf(v) >= 200000)) ?? highest(aac)
  }
  const exact128 = aac.filter(
    (v) => String(v.attrs.AUDIO ?? '').toLowerCase() === 'audio-stereo-128'
  )
  if (exact128.length) return exact128[0]
  return highest(aac.filter((v) => bandwidthOf(v) < 200000)) ?? highest(aac)
}

const flatTemplate = (data: Record<string, unknown>): string => {
  const out: Record<string, string> = {}
  for (const key of ['ctx', 'state', 'rcx', 'rax', 'rdx', 'r9', 'rbp']) {
    const value = data?.[key]
    if (value == null) throw new Error(`解密模板缺少字段 ${key}`)
    out[key] = String(value)
  }
  return JSON.stringify(out)
}

const requestTemplate = async (
  apiKey: string,
  musicId: string,
  uri: string
): Promise<string> => {
  const { body, statusCode } = await httpFetch(getLinglanEndpoint('/music/key'), {
    method: 'post',
    headers: linglanHeaders(apiKey),
    timeout: 20000,
    body: { source: 'am', musicId, uri },
  }).promise
  // 聆澜的 POST /music/key 返回 HTTP 201 Created，不能只接受 200。
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(`聆澜解密模板请求失败 (${statusCode})`)
  }
  const root = (body ?? {}) as Record<string, any>
  const code = Number(root.code)
  if (!Number.isNaN(code) && code !== 0 && code !== 200) {
    throw new Error(root.message || `聆澜解密模板错误: ${code}`)
  }
  let data: any = root.data ?? root
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data)
    } catch {
      throw new Error('聆澜解密模板格式异常')
    }
  }
  return flatTemplate(data)
}

let prefetchTemplate: string | null = null
const songTemplates = new Map<string, string>()
const SONG_TEMPLATE_CACHE_MAX = 30

const getPrefetchTemplate = async (apiKey: string): Promise<string> => {
  if (!prefetchTemplate) {
    prefetchTemplate = await requestTemplate(
      apiKey,
      '0',
      'skd://itunes.apple.com/P000000000/s1/e1'
    )
  }
  return prefetchTemplate
}

const getSongTemplate = async (
  apiKey: string,
  adamId: string,
  songKey: string
): Promise<string> => {
  const cacheKey = `${adamId}|${songKey}`
  const cached = songTemplates.get(cacheKey)
  if (cached) return cached
  const template = await requestTemplate(apiKey, adamId, songKey)
  if (songTemplates.size >= SONG_TEMPLATE_CACHE_MAX) {
    const oldest = songTemplates.keys().next().value
    if (oldest) songTemplates.delete(oldest)
  }
  songTemplates.set(cacheKey, template)
  return template
}

// ---------------------------------------------------------------------------
// 本地文件缓存
// ---------------------------------------------------------------------------

const cacheDir = () => RNFetchBlob.fs.dirs.CacheDir

const existsWithData = async (path: string): Promise<boolean> => {
  try {
    if (!(await RNFetchBlob.fs.exists(path))) return false
    const stat = await RNFetchBlob.fs.stat(path)
    return Number(stat.size) > 1024
  } catch {
    return false
  }
}

const inflight = new Map<string, Promise<LinglanMusicUrlResult>>()
// 失败负缓存：播放器失败会自动快速重试，若每次都打聆澜接口会触发限流/封 key。
const failureCache = new Map<string, { until: number; message: string }>()
const songFailureCache = new Map<string, { until: number; message: string }>()
const FAILURE_TTL_MS = 60_000
const SONG_FAILURE_TTL_MS = 90_000
const readFailure = (cache: Map<string, { until: number; message: string }>, key: string) => {
  const hit = cache.get(key)
  if (!hit) return ''
  if (hit.until > Date.now()) return hit.message
  cache.delete(key)
  return ''
}

const downloadFile = async (url: string, path: string, range?: string): Promise<void> => {
  // 先写 .part，完整下载后再改名；中途被杀进程不会留下被误判为完整的缓存。
  const partPath = `${path}.part`
  await RNFetchBlob.fs.unlink(partPath).catch(() => {})
  const res = await RNFetchBlob.config({
    path: partPath,
    fileCache: false,
    timeout: 120000,
  }).fetch('GET', url, { 'User-Agent': WEB_UA, Accept: '*/*', ...(range ? { Range: range } : {}) })
  const status = res.respInfo?.status ?? 0
  if (range ? status !== 206 : status !== 200 && status !== 206) {
    await RNFetchBlob.fs.unlink(partPath).catch(() => {})
    throw new Error(`下载 AM 音频失败 (${status})`)
  }
  if (range) {
    const [start, end] = range.slice('bytes='.length).split('-').map(Number)
    if (Number((await RNFetchBlob.fs.stat(partPath)).size) !== end - start + 1) {
      await RNFetchBlob.fs.unlink(partPath).catch(() => {})
      throw new Error('AM 音频片段长度不符')
    }
  }
  if (await RNFetchBlob.fs.exists(path)) await RNFetchBlob.fs.unlink(path).catch(() => {})
  await RNFetchBlob.fs.mv(partPath, path)
}

const assembleHlsAudio = async (
  segments: AmMediaPlaylist['segments'],
  path: string
): Promise<void> => {
  const partPath = `${path}.part`
  const segmentPath = `${path}.segment`
  await RNFetchBlob.fs.unlink(partPath).catch(() => {})
  try {
    for (const segment of segments) {
      await downloadFile(segment.url, segmentPath, segment.range)
      await RNFetchBlob.fs.appendFile(
        partPath,
        await RNFetchBlob.fs.readFile(segmentPath, 'base64'),
        'base64'
      )
      await RNFetchBlob.fs.unlink(segmentPath)
    }
    if (!(await existsWithData(partPath))) throw new Error('AM 音频片段为空')
    await RNFetchBlob.fs.mv(partPath, path)
  } finally {
    await RNFetchBlob.fs.unlink(segmentPath).catch(() => {})
    await RNFetchBlob.fs.unlink(partPath).catch(() => {})
  }
}

const readSmallText = async (path: string, maxBytes = 512 * 1024): Promise<string | null> => {
  try {
    const stat = await RNFetchBlob.fs.stat(path)
    if (Number(stat.size) > maxBytes) return null
    return await RNFetchBlob.fs.readFile(path, 'utf8')
  } catch {
    return null
  }
}

const findDecryptedCache = async (adamId: string, quality: LX.Quality): Promise<string> => {
  for (const ext of ['flac', 'm4a']) {
    const path = `${cacheDir()}/am_${adamId}_${quality}.${ext}`
    if (await existsWithData(path)) return path
  }
  return ''
}

/**
 * 返回可播放的本地文件（`file://`）。内部完成：
 * 下载取流地址 -> 按内容识别 m3u8 / m4p -> 需要时取两把模板 -> 原生解密/脱壳，
 * ALAC 一律软解码转 FLAC。m4p（wrapper-lite）不消耗模板接口。
 */
export const getLinglanAmPlayUrl = async (
  songInfo: LX.Music.MusicInfo,
  quality: LX.Quality
): Promise<LinglanMusicUrlResult> => {
  const builtin = isBuiltinAmEnabled()
  const apiKey = getLinglanApiKey()
  if (!builtin && !isLinglanEnabled()) throw new Error('聆澜 API 未启用或未配置 Key')

  const songId = String(
    (songInfo as any)?.songmid ?? (songInfo as any)?.id ?? (songInfo as any)?.meta?.songId ?? ''
  ).trim()
  if (!songId) throw new Error('歌曲 ID 不存在')

  const cacheKey = `${builtin ? 'amb' : 'aml'}|${songId}|${quality}`
  const songFailureKey = `${builtin ? 'amb' : 'aml'}|${songId}`
  const songFailure = readFailure(songFailureCache, songFailureKey)
  if (songFailure) throw new Error(songFailure)
  const recentFailure = readFailure(failureCache, cacheKey)
  if (recentFailure) throw new Error(recentFailure)
  const pending = inflight.get(cacheKey)
  if (pending) return pending

  const task = (async (): Promise<LinglanMusicUrlResult> => {
    // 已解密过的歌曲直接命中缓存，不再消耗聆澜接口额度。
    const cached = await findDecryptedCache(songId, quality)
    if (cached) {
      log.info(`am_decrypt_cache_hit id=${songId} quality=${quality}`)
      return { url: `file://${cached}`, type: quality, amMeta: { adamId: songId } }
    }

    const info: LinglanMusicUrlResult = builtin
      ? await getBuiltinAmUrl(songId).then((result) => ({
          url: result.url,
          type: quality,
          amMeta: { adamId: result.adamId },
        }))
      : await getLinglanMusicUrl(songInfo, quality)
    const adamId = String(info.amMeta.adamId ?? songId).trim() || songId
    const started = Date.now()

    const sourcePath = `${cacheDir()}/am_${adamId}_${quality}.source`
    if (!(await RNFetchBlob.fs.exists(sourcePath))) {
      await downloadFile(info.url, sourcePath)
    }

    // 聆澜有时返回 HLS 播放列表，有时直接返回渐进式 m4p（wrapper-lite）。
    let media: AmMediaPlaylist | null = null
    let mediaPath = sourcePath
    const playlistText = await readSmallText(sourcePath)
    if (playlistText && playlistText.trimStart().startsWith('#EXTM3U')) {
      let mediaText = playlistText
      let baseUrl = info.url
      if (mediaText.includes('#EXT-X-STREAM-INF:')) {
        const variant = pickVariant(parseVariants(mediaText, info.url), quality)
        if (!variant) throw new Error('AM 播放列表没有可用音质档位')
        baseUrl = variant.uri
        mediaText = await fetchText(variant.uri)
      }
      media = parseMediaPlaylist(mediaText, baseUrl)
      if (!media.segments.length) throw new Error('AM 播放列表缺少音频地址')
      mediaPath = `${cacheDir()}/am_${adamId}_${quality}.hls.v2.mp4`
      if (!(await existsWithData(mediaPath))) {
        await assembleHlsAudio(media.segments, mediaPath)
      }
      await RNFetchBlob.fs.unlink(sourcePath).catch(() => {})
    }

    const probe = await probeAmAudio(mediaPath)
    if (probe.kind === 'unknown') throw new Error('无法识别的 AM 音频文件')
    const outExt = probe.codec === 'alac' ? 'flac' : 'm4a'
    const decPath = `${cacheDir()}/am_${adamId}_${quality}.${outExt}`
    const amMeta = { ...info.amMeta, adamId, codec: probe.codec }

    try {
      if (probe.kind === 'fmp4') {
        if (!media || (!media.songKey && !media.prefetchKey)) {
          throw new Error('AM 播放列表缺少解密密钥 URI')
        }
        const keyUri = media.songKey || media.prefetchKey
        const fetchPrefetch = () =>
          builtin ? getBuiltinAmPrefetchTemplate() : getPrefetchTemplate(apiKey)
        const fetchSong = (uri: string) =>
          builtin ? getBuiltinAmTemplate(adamId, uri) : getSongTemplate(apiKey, adamId, uri)
        const prefetchJson = await fetchPrefetch()
        const songJson = await fetchSong(keyUri)
        try {
          await processAmAudio(mediaPath, decPath, prefetchJson, songJson)
        } catch (err) {
          // 模板可能已过期（服务端轮换）：清掉缓存重取一次再试。
          prefetchTemplate = null
          songTemplates.delete(`${adamId}|${keyUri}`)
          log.warn(`am_decrypt_retry id=${adamId} reason=${(err as Error)?.message || 'unknown'}`)
          const freshPrefetch = await fetchPrefetch()
          const freshSong = await fetchSong(keyUri)
          await processAmAudio(mediaPath, decPath, freshPrefetch, freshSong)
        }
      } else {
        // wrapper-lite 渐进式 m4p：无需模板。
        await processAmAudio(mediaPath, decPath)
      }
    } catch (err) {
      await RNFetchBlob.fs.unlink(mediaPath).catch(() => {})
      const message = String((err as Error)?.message || err)
      if (message.includes('fairplay1_m4p')) {
        throw new Error('该歌曲上游只返回 FairPlay 1 加密的 m4p，聆澜暂未提供可解密的 HLS 流')
      }
      throw err
    }

    await RNFetchBlob.fs.unlink(mediaPath).catch(() => {})
    log.info(
      `am_decrypt_done id=${adamId} quality=${quality} kind=${probe.kind} ` +
        `codec=${probe.codec || '-'} ms=${Date.now() - started}`
    )

    return { url: `file://${decPath}`, type: quality, amMeta }
  })()

  inflight.set(cacheKey, task)
  try {
    return await task
  } catch (err) {
    const message = String((err as Error)?.message || err)
    failureCache.set(cacheKey, { until: Date.now() + FAILURE_TTL_MS, message })
    // 上游取 m3u8 失败与音质无关，同歌其它档位也直接短路，避免 5 档 × 重试打爆接口。
    if (message.includes('failed to get m3u8') || builtin) {
      songFailureCache.set(songFailureKey, {
        until: Date.now() + SONG_FAILURE_TTL_MS,
        message: builtin
          ? `内置 AM 接口暂时不可用：${message}`
          : '聆澜上游暂时无法获取该歌曲（failed to get m3u8），请稍后再试',
      })
    }
    throw err
  } finally {
    inflight.delete(cacheKey)
  }
}
