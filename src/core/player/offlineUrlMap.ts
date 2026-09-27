/**
 * 离线播放兜底：记录「歌曲 → 上次实际提交给播放器的 URL」的持久化映射。
 *
 * 背景：ExoPlayer 的 SimpleCache（rntp）以**完整 URL 字符串**为缓存 key，边播边透写。
 * 但各平台每次取的 URL 带签名/过期参数，两次不同 → 跨播放几乎命中不了缓存；
 * 且断网时播放流程死在「取 URL」阶段（getMusicUrl 需联网），根本走不到播放器层。
 * 结果：缓存涨到几个 G，却几乎从不被读——离线时已缓存的歌也播不了。
 *
 * 本模块补上缺失的一环：
 *   1. 每次成功把 URL 提交给 TrackPlayer 时记录一条映射（player.ts 调 recordOfflineUrl）；
 *   2. 取 URL 全链路失败（多为离线）时查映射，并用 TrackPlayer.isCached()（读原生缓存索引，
 *      不发网络请求）确认该 URL 在 ExoPlayer 缓存里真有数据（player.ts 调 getOfflineCachedUrl）；
 *   3. 命中则直接把旧 URL 喂给播放器——离线时 CacheDataSource 命中缓存不会请求上游，
 *      URL 里的签名过期与否不影响缓存命中。
 *
 * 局限：只对「缓存里已有该 URL 音频数据」的歌有效（完整或部分均可）；
 * 被 LRU 淘汰掉的就只能等联网。
 */
import { existsFile, privateStorageDirectoryPath, readFile, writeFile } from '@/utils/fs'
import { isCached } from '@/plugins/player/utils'

const MAP_PATH = privateStorageDirectoryPath + '/offline_url_map.json'
const MAX_ENTRIES = 300

interface OfflineUrlEntry {
  url: string
  quality: string
  ts: number
}

const urlMap = new Map<string, OfflineUrlEntry>()
let isLoaded = false
let loadPromise: Promise<void> | null = null

// 离线映射以「源||歌曲id||音质」为键：同一首歌的多个音质各自独立记录与缓存，
// 互不覆盖（SimpleCache 本身也按不同 URL 分别缓存）。升级前旧格式「源||id」不含音质，
// 在 getOfflineCachedUrl 中做兼容兜底。
const entryKey = (source: string, id: string, quality: string) => `${source}||${id}||${quality}`

const load = async () => {
  if (isLoaded) return
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        if (await existsFile(MAP_PATH)) {
          const raw = await readFile(MAP_PATH)
          const obj = JSON.parse(raw) as Record<string, OfflineUrlEntry>
          for (const [key, entry] of Object.entries(obj)) {
            if (entry && typeof entry.url === 'string') urlMap.set(key, entry)
          }
        }
      } catch (err: unknown) {
        console.log('OFFLINE_CACHE event=map_read_failed action=rebuild error=', err instanceof Error ? err.message : err)
      }
      isLoaded = true
    })()
  }
  return loadPromise
}

// 立即落盘：映射文件仅 300 条以内、体积极小，每次记录直接写，消除 3s 防抖丢失窗口
// （半截断网/杀进程/开发热重载导致映射未落盘 → 离线查不到 → 表现成「有缓存却播不了」）。
const saveNow = () => {
  const obj: Record<string, OfflineUrlEntry> = {}
  for (const [key, entry] of urlMap) obj[key] = entry
  writeFile(MAP_PATH, JSON.stringify(obj))
    .then(() => { console.log(`CACHE_TRACE#0 OFFLINE_CACHE event=map_persisted entries=${Object.keys(obj).length}`) })
    .catch((err: unknown) => {
      console.log('OFFLINE_CACHE event=map_write_failed error=', err instanceof Error ? err.message : err)
    })
}

const evictOldest = () => {
  let oldestKey: string | null = null
  let oldestTs = Infinity
  for (const [key, entry] of urlMap) {
    if (entry.ts < oldestTs) {
      oldestTs = entry.ts
      oldestKey = key
    }
  }
  if (oldestKey) urlMap.delete(oldestKey)
}

/** 播放器成功拿到 URL 并提交播放后调用（player.ts setMusicUrl 成功分支） */
export const recordOfflineUrl = (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  url: string,
  quality?: string
) => {
  // 只记录在线 HTTP 直链（本地文件/WebDAV file:// 无需缓存映射）
  if (!/^https?:\/\//i.test(url)) return
  // 下载项本身就是本地文件，不走在线缓存
  if ('progress' in musicInfo) return
  const source = musicInfo.source
  const id = musicInfo.id
  if (!source || !id) return
  const q = quality ?? ''
  const newKey = entryKey(source, id, q)
  while (urlMap.size >= MAX_ENTRIES) evictOldest()
  // 自修复：同一首歌、同一个 URL，但音质标注不同的旧记录（历史脏数据，常见是把 flac 误标成 master）
  // 直接覆盖删除，避免离线回退时命中错误音质导致「显示母带、实为 SQ/flac」。
  for (const [k, e] of urlMap) {
    if (k !== newKey && k.startsWith(`${source}||${id}||`) && e.url === url && e.quality !== q) {
      urlMap.delete(k)
    }
  }
  urlMap.set(newKey, { url, quality: q, ts: Date.now() })
  console.log(`CACHE_TRACE#1 OFFLINE_CACHE event=map_recorded song_id=${id} source=${source} quality=${q || 'unspecified'} url=${url}`)
  saveNow()
}

/**
 * 查这首歌是否有「已缓存的音频 URL」。离线安全：
 * isCached 走原生缓存索引，不发任何网络请求。命中后由调用方直接把该 URL 喂给播放器。
 */
export const getOfflineCachedUrl = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  quality?: string
): Promise<{ url: string, quality: string } | null> => {
  if ('progress' in musicInfo) return null
  const source = musicInfo.source
  const id = musicInfo.id
  if (!source || !id) return null
  // 权威音质：调用方应传入 getPlayQuality 算出的真实意图音质（离线也能从歌曲本地音质表得出）。
  // 以它作为离线回退的显示音质，避免信任可能脏掉的记录值（早期版本把 flac 误记成 master）。
  // 仅在无权威音质时回退到记录值。
  const requestedQuality = quality ?? ''
  await load()
  // 优先精确匹配「源||id||音质」；未命中时兼容升级前旧格式「源||id」。
  // 升级前已缓存的歌仍能离线续播，重播在线后会写入新格式 key 覆盖。
  let key = entryKey(source, id, requestedQuality)
  let entry = requestedQuality ? urlMap.get(key) : undefined
  if (!entry) {
    const legacy = urlMap.get(`${source}||${id}`)
    if (legacy && legacy.url) {
      entry = legacy
      key = `${source}||${id}`
    }
  }
  if (!entry) {
    // 精确匹配/旧格式均未命中：扫描该歌所有已记录音质，挑任一仍驻留原生缓存的续播，
    // 贴合「有缓存就能播」的离线需求（在线听过某音质、离线切到另一音质时也能借已缓存音质续播）。
    // 优先挑「音质==权威意图音质」的条目，避免借到错标音质的历史脏记录。
    let found: { key: string, entry: OfflineUrlEntry } | null = null
    const stale: string[] = []
    for (const [k, e] of urlMap) {
      if (!k.startsWith(`${source}||${id}||`)) continue
      const ok = await isCached(e.url).catch(() => false)
      if (ok) {
        if (e.quality === requestedQuality) { found = { key: k, entry: e }; break }
        if (!found) found = { key: k, entry: e }
      } else stale.push(k)
    }
    for (const k of stale) urlMap.delete(k)
    if (stale.length) saveNow()
    if (found) {
      const finalQuality = requestedQuality || found.entry.quality
      console.log(`CACHE_TRACE#7 OFFLINE_CACHE event=hit_with_quality_fallback song_id=${id} source=${source} quality=${finalQuality} url=${found.entry.url}`)
      return { url: found.entry.url, quality: finalQuality }
    }
    // [缓存追踪#5] 该歌从没成功提交过播放 URL（或映射被 LRU 清掉/全部已淘汰），离线兜底无从下手
    console.log(`CACHE_TRACE#5 OFFLINE_CACHE event=fallback_map_miss song_id=${id} source=${source} quality=${requestedQuality || 'unspecified'}`)
    return null
  }
  const cached = await isCached(entry.url).catch(() => false)
  if (!cached) {
    // 缓存已被 LRU 淘汰/清空：删掉失效映射，避免下次空查
    // [缓存追踪#6] 映射还在，但原生缓存里已没有该 URL 的数据（LRU 淘汰/清缓存/当时没缓存全）
    console.log(`CACHE_TRACE#6 OFFLINE_CACHE event=fallback_cache_invalid song_id=${id} source=${source} quality=${entry.quality}`)
    urlMap.delete(key)
    saveNow()
    return null
  }
  // [缓存追踪#7] 离线命中且原生缓存索引确认该 URL 有数据（isCached=true），
  // 即「音频字节确实躺在本地 SimpleCache」，离线把该 URL 喂给播放器即走本地，不请求网络
  const finalQuality = requestedQuality || entry.quality
  console.log(`CACHE_TRACE#7 OFFLINE_CACHE event=hit song_id=${id} source=${source} quality=${finalQuality} url=${entry.url}`)
  return { url: entry.url, quality: finalQuality }
}
