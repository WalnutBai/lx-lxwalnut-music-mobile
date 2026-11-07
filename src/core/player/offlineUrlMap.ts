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
        console.log(
          'OFFLINE_CACHE event=map_read_failed action=rebuild error=',
          err instanceof Error ? err.message : err
        )
      }
      isLoaded = true
    })()
  }
  return loadPromise
}

const saveNow = () => {
  const obj: Record<string, OfflineUrlEntry> = {}
  for (const [key, entry] of urlMap) obj[key] = entry
  writeFile(MAP_PATH, JSON.stringify(obj))
    .then(() => {
      console.log(
        `CACHE_TRACE#0 OFFLINE_CACHE event=map_persisted entries=${Object.keys(obj).length}`
      )
    })
    .catch((err: unknown) => {
      console.log(
        'OFFLINE_CACHE event=map_write_failed error=',
        err instanceof Error ? err.message : err
      )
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

export const recordOfflineUrl = (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  url: string,
  quality?: string
) => {
  if (!/^https?:\/\//i.test(url)) return
  // 本地 QMC 中继端口每次启动都会变，记下来只会在离线时拿到死地址
  if (/^https?:\/\/127\.0\.0\.1[:/]/i.test(url)) return
  if ('progress' in musicInfo) return
  const source = musicInfo.source
  const id = musicInfo.id
  if (!source || !id) return
  const q = quality ?? ''
  const newKey = entryKey(source, id, q)
  while (urlMap.size >= MAX_ENTRIES) evictOldest()
  for (const [k, e] of urlMap) {
    if (k !== newKey && k.startsWith(`${source}||${id}||`) && e.url === url && e.quality !== q) {
      urlMap.delete(k)
    }
  }
  urlMap.set(newKey, { url, quality: q, ts: Date.now() })
  console.log(
    `CACHE_TRACE#1 OFFLINE_CACHE event=map_recorded song_id=${id} source=${source} quality=${q || 'unspecified'} url=${url}`
  )
  saveNow()
}

export const getOfflineCachedUrl = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  quality?: string
): Promise<{ url: string; quality: string } | null> => {
  if ('progress' in musicInfo) return null
  const source = musicInfo.source
  const id = musicInfo.id
  if (!source || !id) return null
  const requestedQuality = quality ?? ''
  await load()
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
    let found: { key: string; entry: OfflineUrlEntry } | null = null
    const stale: string[] = []
    for (const [k, e] of urlMap) {
      if (!k.startsWith(`${source}||${id}||`)) continue
      const ok = await isCached(e.url).catch(() => false)
      if (ok) {
        if (e.quality === requestedQuality) {
          found = { key: k, entry: e }
          break
        }
        if (!found) found = { key: k, entry: e }
      } else stale.push(k)
    }
    for (const k of stale) urlMap.delete(k)
    if (stale.length) saveNow()
    if (found) {
      const finalQuality = requestedQuality || found.entry.quality
      console.log(
        `CACHE_TRACE#7 OFFLINE_CACHE event=hit_with_quality_fallback song_id=${id} source=${source} quality=${finalQuality} url=${found.entry.url}`
      )
      return { url: found.entry.url, quality: finalQuality }
    }
    console.log(
      `CACHE_TRACE#5 OFFLINE_CACHE event=fallback_map_miss song_id=${id} source=${source} quality=${requestedQuality || 'unspecified'}`
    )
    return null
  }
  const cached = await isCached(entry.url).catch(() => false)
  if (!cached) {
    console.log(
      `CACHE_TRACE#6 OFFLINE_CACHE event=fallback_cache_invalid song_id=${id} source=${source} quality=${entry.quality}`
    )
    urlMap.delete(key)
    saveNow()
    return null
  }
  const finalQuality = requestedQuality || entry.quality
  console.log(
    `CACHE_TRACE#7 OFFLINE_CACHE event=hit song_id=${id} source=${source} quality=${finalQuality} url=${entry.url}`
  )
  return { url: entry.url, quality: finalQuality }
}
