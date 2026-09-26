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
const SAVE_DELAY_MS = 3_000

interface OfflineUrlEntry {
  url: string
  quality: string
  ts: number
}

const urlMap = new Map<string, OfflineUrlEntry>()
let isLoaded = false
let loadPromise: Promise<void> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null

const entryKey = (source: string, id: string) => `${source}||${id}`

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
        console.log('[离线缓存] 映射文件读取失败(将重建):', err instanceof Error ? err.message : err)
      }
      isLoaded = true
    })()
  }
  return loadPromise
}

const scheduleSave = () => {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    const obj: Record<string, OfflineUrlEntry> = {}
    for (const [key, entry] of urlMap) obj[key] = entry
    writeFile(MAP_PATH, JSON.stringify(obj)).catch((err: unknown) => {
      console.log('[离线缓存] 映射文件写入失败:', err instanceof Error ? err.message : err)
    })
  }, SAVE_DELAY_MS)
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
  while (urlMap.size >= MAX_ENTRIES) evictOldest()
  urlMap.set(entryKey(source, id), { url, quality: quality ?? '', ts: Date.now() })
  scheduleSave()
}

/**
 * 查这首歌是否有「已缓存的音频 URL」。离线安全：
 * isCached 走原生缓存索引，不发任何网络请求。命中后由调用方直接把该 URL 喂给播放器。
 */
export const getOfflineCachedUrl = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
): Promise<{ url: string, quality: string } | null> => {
  if ('progress' in musicInfo) return null
  const source = musicInfo.source
  const id = musicInfo.id
  if (!source || !id) return null
  await load()
  const key = entryKey(source, id)
  const entry = urlMap.get(key)
  if (!entry) {
    // [缓存追踪#5] 该歌从没成功提交过播放 URL（或映射被 LRU 清掉），离线兜底无从下手
    console.log(`[缓存追踪#5] 离线兜底: 映射未命中 songId=${id} source=${source}`)
    return null
  }
  const cached = await isCached(entry.url).catch(() => false)
  if (!cached) {
    // 缓存已被 LRU 淘汰/清空：删掉失效映射，避免下次空查
    // [缓存追踪#6] 映射还在，但原生缓存里已没有该 URL 的数据（LRU 淘汰/清缓存/当时没缓存全）
    console.log(`[缓存追踪#6] 离线兜底: 映射存在但缓存已失效(淘汰/未缓存全) songId=${id} source=${source}`)
    urlMap.delete(key)
    scheduleSave()
    return null
  }
  return { url: entry.url, quality: entry.quality }
}
