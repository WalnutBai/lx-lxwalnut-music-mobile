import { useEffect, useState } from 'react'
import Event from '@/event/Event'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { unlink, stat } from '@/utils/fs'
import { findOnlineCoverUrl } from '@/core/music'
import { LOCAL_LIBRARY_VERSION, LM_SETTING_KEYS, LOCAL_MUSIC_DEFAULT_MIN_DURATION } from './config'
import type { LocalLibrary, LocalSong, ScanProgress, ScanResult } from './types'
import { getLibrary, saveLibrary, clearLibrary as clearPersistence } from './persistence'
import { scanLibrary, scanFolderTree, groupSongs } from './scan'
import { getLocalDownloadDir } from './utils'
import { readAudioQuality, classifyLocalQuality } from '@/utils/localAudioQuality'

const localMusicEvent = new Event()

interface LocalMusicState {
  library: LocalLibrary | null
  loaded: boolean
  isScanning: boolean
  scanProgress: ScanProgress | null
  lastScanAt: number
}

const state: LocalMusicState = {
  library: null,
  loaded: false,
  isScanning: false,
  scanProgress: null,
  lastScanAt: 0,
}

let scanCanceled = false

export const loadLibraryFromCache = async (): Promise<LocalLibrary | null> => {
  if (state.loaded) return state.library
  const library = await getLibrary()
  state.library = library
  state.loaded = true
  localMusicEvent.emit('libraryUpdated', state.library)
  return library
}

const buildLibrary = (result: ScanResult): LocalLibrary => ({
  version: LOCAL_LIBRARY_VERSION,
  updatedAt: Date.now(),
  songs: result.songs,
  folders: result.folders,
  albums: result.albums,
  artists: result.artists,
})

export const startScan = async (): Promise<ScanResult | null> => {
  if (state.isScanning) return null
  state.isScanning = true
  scanCanceled = false
  state.scanProgress = { phase: 'scanning', count: 0, currentPath: '' }
  localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
  let lastEmit = 0
  const emitProgress = (p: ScanProgress) => {
    state.scanProgress = p
    const now = Date.now()
    if (now - lastEmit > 100 || p.phase !== 'scanning') {
      lastEmit = now
      localMusicEvent.emit('scanUpdated', { ...p })
    }
  }
  try {
    const result = await scanLibrary((p) => {
      if (scanCanceled) return
      emitProgress(p)
    })
    if (scanCanceled) {
      state.isScanning = false
      return null
    }
    const library = buildLibrary(result)
    state.library = library
    state.lastScanAt = Date.now()
    await saveLibrary(result)
    localMusicEvent.emit('libraryUpdated', state.library)
    state.scanProgress = { phase: 'done', count: result.songs.length, currentPath: '' }
    localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
    return result
  } catch (error: any) {
    state.scanProgress = { phase: 'error', count: 0, currentPath: '', error: error?.message ?? '' }
    localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
    return null
  } finally {
    state.isScanning = false
  }
}

export const cancelScan = () => {
  if (!state.isScanning) return
  scanCanceled = true
  state.isScanning = false
  localMusicEvent.emit('scanUpdated', {
    ...(state.scanProgress ?? { phase: 'done', count: 0, currentPath: '' }),
  })
}



let ctimeFillStarted = false

export const fillMissingCtimes = async (): Promise<void> => {
  if (ctimeFillStarted || !state.library) return
  const missing = state.library.songs.filter((s) => !s.ctime && s.path)
  if (!missing.length) return
  ctimeFillStarted = true
  try {
    const byId = new Map(state.library.songs.map((s) => [s.id, s]))
    for (const s of missing) {
      try {
        const st = await stat(s.path)
        if (st?.lastModified) {
          const target = byId.get(s.id)
          if (target) target.ctime = st.lastModified
        }
      } catch {}
    }
    const songs = [...byId.values()]
    const grouped = groupSongs(songs)
    const library: LocalLibrary = {
      ...state.library,
      songs,
      folders: grouped.folders,
      albums: grouped.albums,
      artists: grouped.artists,
      updatedAt: Date.now(),
    }
    state.library = library
    await saveLibrary({
      songs,
      folders: grouped.folders,
      albums: grouped.albums,
      artists: grouped.artists,
    })
    localMusicEvent.emit('libraryUpdated', library)
  } finally {
    ctimeFillStarted = false
  }
}

let qualityFillStarted = false

const readQualityWithLog = async (s: LocalSong, reason: string): Promise<boolean> => {
  const raw = await readAudioQuality(s.path)
  if (!raw) {
    console.log(`LOCAL_QUALITY event=probe_failed reason=${reason} song=${s.name} path=${s.path}`)
    return false
  }
  const quality = classifyLocalQuality({
    mime: raw.mime || (s.path.match(/\.([a-zA-Z0-9]+)$/)?.[1] ?? ''),
    bitRate: raw.bitRate,
    sampleRate: raw.sampleRate,
    bitDepth: raw.bitDepth,
    channels: raw.channels,
  })
  const changed = s.quality !== quality
  console.log(
    `[本地音质] ${reason} ｜ 判定=${quality} ｜ 原始 mime=${raw.mime} bitRate=${raw.bitRate} sampleRate=${raw.sampleRate} bitDepth=${raw.bitDepth} channels=${raw.channels} ｜ 原档位=${s.quality ?? '无'} ${changed ? '→ 已更新' : '→ 无变化'} ｜ ${s.name}`
  )
  if (changed) {
    s.sampleRate = raw.sampleRate
    s.bitDepth = raw.bitDepth
    s.channels = raw.channels
    s.quality = quality
  }
  return changed
}

export const fillMissingQualities = async (): Promise<void> => {
  if (qualityFillStarted || !state.library) return
  const missing = state.library.songs.filter((s) => !s.quality && s.path)
  if (!missing.length) {
    console.log(
      `LOCAL_QUALITY event=backfill_skipped reason=all_tagged total=${state.library.songs.length}`
    )
    return
  }
  console.log(
    `LOCAL_QUALITY event=backfill_started missing=${missing.length} total=${state.library.songs.length}`
  )
  qualityFillStarted = true
  try {
    const byId = new Map(state.library.songs.map((s) => [s.id, s]))
    const touched = new Set<string>()
    for (const s of missing) {
      const target = byId.get(s.id)
      if (!target) continue
      try {
        const changed = await readQualityWithLog(target, '回填')
        if (changed) touched.add(s.id)
      } catch {
        console.log(`LOCAL_QUALITY event=backfill_error song=${target.name} path=${target.path}`)
      }
    }
    if (!touched.size) {
      console.log('LOCAL_QUALITY event=backfill_finished changed=0')
      return
    }
    const songs = [...byId.values()]
    const grouped = groupSongs(songs)
    const library: LocalLibrary = {
      ...state.library,
      songs,
      folders: grouped.folders,
      albums: grouped.albums,
      artists: grouped.artists,
      updatedAt: Date.now(),
    }
    state.library = library
    await saveLibrary({
      songs,
      folders: grouped.folders,
      albums: grouped.albums,
      artists: grouped.artists,
    })
    localMusicEvent.emit('libraryUpdated', library)
    console.log(`LOCAL_QUALITY event=backfill_finished changed=${touched.size}`)
  } finally {
    qualityFillStarted = false
  }
}

export const recheckAllQualities = async (): Promise<number> => {
  if (qualityFillStarted || !state.library) return 0
  console.log(`LOCAL_QUALITY event=manual_rescan_started total=${state.library.songs.length}`)
  qualityFillStarted = true
  try {
    const byId = new Map(state.library.songs.map((s) => [s.id, s]))
    const touched = new Set<string>()
    for (const s of state.library.songs) {
      const target = byId.get(s.id)
      if (!target || !target.path) continue
      try {
        const changed = await readQualityWithLog(target, '手动重检')
        if (changed) touched.add(s.id)
      } catch {
        console.log(
          `LOCAL_QUALITY event=manual_rescan_error song=${target.name} path=${target.path}`
        )
      }
    }
    if (!touched.size) {
      console.log('LOCAL_QUALITY event=manual_rescan_finished changed=0')
      return 0
    }
    const songs = [...byId.values()]
    const grouped = groupSongs(songs)
    const library: LocalLibrary = {
      ...state.library,
      songs,
      folders: grouped.folders,
      albums: grouped.albums,
      artists: grouped.artists,
      updatedAt: Date.now(),
    }
    state.library = library
    await saveLibrary({
      songs,
      folders: grouped.folders,
      albums: grouped.albums,
      artists: grouped.artists,
    })
    localMusicEvent.emit('libraryUpdated', library)
    console.log(`LOCAL_QUALITY event=manual_rescan_finished changed=${touched.size}`)
    return touched.size
  } finally {
    qualityFillStarted = false
  }
}

let folderScanning = false
let pendingFolderPath: string | null = null

export const scanFolder = async (folderPath: string): Promise<number> => {
  if (!folderPath) return 0
  if (folderScanning) {
    console.log('LOCAL_SCAN event=scan_in_progress action=record_pending path=', folderPath)
    pendingFolderPath = folderPath
    return 0
  }
  folderScanning = true
  try {
    const setting = settingState.setting
    const enableDurationFilter = setting[LM_SETTING_KEYS.enableDurationFilter] ?? true
    const minDuration = setting[LM_SETTING_KEYS.minDuration] || LOCAL_MUSIC_DEFAULT_MIN_DURATION
    console.log(
      'LOCAL_SCAN event=scan_started path=',
      folderPath,
      'enable_duration_filter=',
      enableDurationFilter,
      'min_duration=',
      minDuration
    )
    const newSongs = await scanFolderTree(folderPath, { enableDurationFilter, minDuration })
    console.log('LOCAL_SCAN event=scan_finished found=', newSongs.length)
    if (!state.library) {
      console.log('LOCAL_SCAN event=library_uninitialized action=build_from_scan')
      const grouped = groupSongs(newSongs)
      const library: LocalLibrary = {
        version: LOCAL_LIBRARY_VERSION,
        updatedAt: Date.now(),
        songs: newSongs,
        folders: grouped.folders,
        albums: grouped.albums,
        artists: grouped.artists,
      }
      state.library = library
      console.log('LOCAL_SCAN event=library_updated reason=built songs=', newSongs.length)
      localMusicEvent.emit('libraryUpdated', library)
      await saveLibrary({
        songs: newSongs,
        folders: grouped.folders,
        albums: grouped.albums,
        artists: grouped.artists,
      }).catch((err: any) => {
        console.warn(
          `LOCAL_SCAN event=save_library_failed phase=build_from_scan reason=${err?.message ?? err} songs=${newSongs.length}`
        )
      })
      return newSongs.length
    }
    console.log(
      'LOCAL_SCAN event=merge_started current=',
      state.library.songs.length,
      '| incoming=',
      newSongs.length
    )
    const byPath = new Map(state.library.songs.map((s) => [s.path, s]))
    let added = 0
    for (const s of newSongs) {
      const exist = byPath.get(s.path)
      if (exist) {
        exist.name = s.name
        exist.singer = s.singer
        exist.album = s.album
        exist.albumKey = s.albumKey
        exist.duration = s.duration
        exist.size = s.size
        exist.ctime = s.ctime
        exist.picUrl = s.picUrl
      } else {
        byPath.set(s.path, s)
        added++
      }
    }
    if (!added) {
      console.log('LOCAL_SCAN event=no_new_songs incoming=', newSongs.length)
      return 0
    }
    const songs = [...byPath.values()]
    const grouped = groupSongs(songs)
    const library: LocalLibrary = {
      ...state.library,
      songs,
      folders: grouped.folders,
      albums: grouped.albums,
      artists: grouped.artists,
      updatedAt: Date.now(),
    }
    state.library = library
    console.log('LOCAL_SCAN event=merge_finished added=', added, '| total=', songs.length)
    localMusicEvent.emit('libraryUpdated', library)
    await saveLibrary({
      songs,
      folders: grouped.folders,
      albums: grouped.albums,
      artists: grouped.artists,
    }).catch((err: any) => {
      console.warn(
        `LOCAL_SCAN event=save_library_failed phase=merge_added reason=${err?.message ?? err} added=${added} songs=${songs.length}`
      )
    })
    return added
  } finally {
    folderScanning = false
    if (pendingFolderPath) {
      const p = pendingFolderPath
      pendingFolderPath = null
      console.log('LOCAL_SCAN event=pending_scan_executed path=', p)
      void scanFolder(p).catch(() => {})
    }
  }
}

export const removeSongs = async (ids: string[]) => {
  if (!state.library || !ids.length) return
  const idSet = new Set(ids)
  const songs = state.library.songs.filter((s) => !idSet.has(s.id))
  const grouped = groupSongs(songs)
  const library: LocalLibrary = {
    ...state.library,
    songs,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
    updatedAt: Date.now(),
  }
  state.library = library
  await saveLibrary({
    songs,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
  })
  localMusicEvent.emit('libraryUpdated', library)
}

export const deleteLocalSongs = async (ids: string[]): Promise<number> => {
  if (!state.library || !ids.length) return 0
  const removedIds: string[] = []
  for (const id of ids) {
    const song = state.library.songs.find((s) => s.id === id)
    if (!song || !song.path) continue
    try {
      await unlink(song.path)
      removedIds.push(id)
    } catch {}
  }
  if (removedIds.length) await removeSongs(removedIds)
  return removedIds.length
}

export const removeDuplicateSongs = async (): Promise<number> => {
  if (!state.library) return 0
  console.log('LOCAL_DEDUPE event=started before=', state.library.songs.length)
  const seen = new Set<string>()
  const keep: LocalSong[] = []
  let removedCount = 0
  for (const s of state.library.songs) {
    const ext = (s.path.match(/\.([a-zA-Z0-9]+)$/)?.[1] || '').toLowerCase()
    const key = [ext, s.name, s.size].join('\u0001')
    if (seen.has(key)) {
      removedCount++
      console.log(`LOCAL_DEDUPE event=removed index=${removedCount} song=${s.name} path=${s.path}`)
      continue
    }
    seen.add(key)
    keep.push(s)
  }
  if (!removedCount) {
    console.log('LOCAL_DEDUPE event=finished removed=0')
    return 0
  }
  const grouped = groupSongs(keep)
  const library: LocalLibrary = {
    ...state.library,
    songs: keep,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
    updatedAt: Date.now(),
  }
  state.library = library
  await saveLibrary({
    songs: keep,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
  })
  console.log(
    `LOCAL_DEDUPE event=finished before=${state.library.songs.length + removedCount} after=${keep.length} removed=${removedCount}`
  )
  localMusicEvent.emit('libraryUpdated', library)
  return removedCount
}

export const updateSongsMeta = async (
  ids: string[],
  meta: { name?: string; singer?: string; album?: string }
) => {
  if (!state.library || !ids.length) return
  const idSet = new Set(ids)
  const songs = state.library.songs.map((s) => {
    if (!idSet.has(s.id)) return s
    const next = { ...s }
    if (meta.name) next.name = meta.name
    if (meta.singer) next.singer = meta.singer
    if (meta.album) next.album = meta.album
    next.albumKey = `${next.album || ''}\u0001${next.singer || ''}`
    return next
  })
  const grouped = groupSongs(songs)
  const library: LocalLibrary = {
    ...state.library,
    songs,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
    updatedAt: Date.now(),
  }
  state.library = library
  await saveLibrary({
    songs,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
  })
  localMusicEvent.emit('libraryUpdated', library)
}

export const blockFolder = async (folderPath: string): Promise<number> => {
  if (!folderPath) return 0
  const current: string[] = settingState.setting[LM_SETTING_KEYS.blockFolders] || []
  if (!current.includes(folderPath)) {
    await updateSetting({ [LM_SETTING_KEYS.blockFolders]: [...current, folderPath] })
  }
  await updateSetting({ [LM_SETTING_KEYS.blockEnabled]: true })
  if (!state.library) return 0
  const base = folderPath.endsWith('/') ? folderPath : folderPath + '/'
  const before = state.library.songs.length
  const songs = state.library.songs.filter(
    (s) => s.folder !== folderPath && !s.folder.startsWith(base)
  )
  if (songs.length === before) return 0
  const grouped = groupSongs(songs)
  const library: LocalLibrary = {
    ...state.library,
    songs,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
    updatedAt: Date.now(),
  }
  state.library = library
  await saveLibrary({
    songs,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
  })
  localMusicEvent.emit('libraryUpdated', library)
  return before - songs.length
}

let coverScanning = false

const preprocessSongInfo = (song: LocalSong) => {
  let name = song.name || ''
  let singer = song.singer || ''
  if (!singer && name.includes(' - ')) {
    const parts = name.split(' - ')
    name = parts[0].trim()
    singer = parts.slice(1).join(' - ').trim()
  }
  let interval = ''
  if (song.duration) {
    const dur = song.duration
    const min = Math.floor(dur / 60)
    const sec = dur % 60
    interval = `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }
  return { name, singer, interval }
}

const fetchCoverForSong = async (song: LocalSong): Promise<string | null> => {
  try {
    const { name, singer, interval } = preprocessSongInfo(song)
    return await findOnlineCoverUrl({
      name,
      singer,
      albumName: song.album || '',
      interval,
    })
  } catch {
    return null
  }
}

export const scanCovers = async (
  onProgress?: (current: number, total: number, name: string) => void
): Promise<number> => {
  if (!state.library || coverScanning) return 0
  coverScanning = true
  state.isScanning = true
  const noCoverSongs = state.library.songs.filter((s) => !s.picUrl)
  const total = noCoverSongs.length
  state.scanProgress = { phase: 'scanning', count: 0, currentPath: `0/${total}` }
  localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
  try {
    let updated = 0
    let current = 0
    const BATCH_SIZE = 5
    for (let i = 0; i < noCoverSongs.length; i += BATCH_SIZE) {
      const batch = noCoverSongs.slice(i, i + BATCH_SIZE)
      const results = await Promise.allSettled(batch.map((song) => fetchCoverForSong(song)))
      for (let j = 0; j < batch.length; j++) {
        current++
        const song = batch[j]
        const result = results[j]
        if (result.status === 'fulfilled' && result.value) {
          song.picUrl = result.value
          updated++
        }
        onProgress?.(current, total, song.name)
      }
      state.scanProgress = { phase: 'scanning', count: current, currentPath: `${current}/${total}` }
      localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
    }
    if (updated > 0) {
      const songs = [...state.library.songs]
      const grouped = groupSongs(songs)
      const library: LocalLibrary = {
        ...state.library,
        songs,
        folders: grouped.folders,
        albums: grouped.albums,
        artists: grouped.artists,
        updatedAt: Date.now(),
      }
      state.library = library
      await saveLibrary({
        songs,
        folders: grouped.folders,
        albums: grouped.albums,
        artists: grouped.artists,
      })
      localMusicEvent.emit('libraryUpdated', library)
    }
    state.scanProgress = { phase: 'done', count: updated, currentPath: '' }
    localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
    return updated
  } catch (error: any) {
    state.scanProgress = { phase: 'error', count: 0, currentPath: '', error: error?.message ?? '' }
    localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
    return 0
  } finally {
    coverScanning = false
    state.isScanning = false
  }
}

export const useLocalLibrary = (): LocalLibrary | null => {
  const [library, setLibrary] = useState<LocalLibrary | null>(state.library)
  useEffect(() => {
    const handleUpdate = () => {
      console.log('LOCAL_SCAN event=library_updated_received songs=', state.library?.songs.length)
      setLibrary(state.library)
    }
    localMusicEvent.on('libraryUpdated', handleUpdate)
    return () => {
      localMusicEvent.off('libraryUpdated', handleUpdate)
    }
  }, [])
  return library
}

export const useLocalScanState = (): {
  isScanning: boolean
  scanProgress: ScanProgress | null
  lastScanAt: number
} => {
  const [scanState, setScanState] = useState({
    isScanning: state.isScanning,
    scanProgress: state.scanProgress,
    lastScanAt: state.lastScanAt,
  })
  useEffect(() => {
    const handleScan = () =>
      setScanState({
        isScanning: state.isScanning,
        scanProgress: state.scanProgress,
        lastScanAt: state.lastScanAt,
      })
    localMusicEvent.on('scanUpdated', handleScan)
    localMusicEvent.on('libraryUpdated', handleScan)
    return () => {
      localMusicEvent.off('scanUpdated', handleScan)
      localMusicEvent.off('libraryUpdated', handleScan)
    }
  }, [])
  return scanState
}

let autoUpdateRegistered = false
const registerDownloadAutoUpdate = () => {
  if (autoUpdateRegistered) return
  autoUpdateRegistered = true
  let lastAt = 0
  const log = (...args: any[]) => console.log('LOCAL_SCAN', ...args)

  const tryTrigger = (trigger: string, force = false) => {
    const now = Date.now()
    if (!force && now - lastAt < 10000) {
      log(`${trigger} 触发被节流拦截（10s 内已触发过）`)
      return
    }
    lastAt = now
    const dir = getLocalDownloadDir()
    log(`${trigger} 触发扫描（force=${force}），下载目录=`, dir)
    if (!dir) {
      log('下载目录为空，跳过')
      return
    }
    const run = async () => {
      if (!state.library) {
        log('曲库未加载，先 loadLibraryFromCache')
        await loadLibraryFromCache()
        log('曲库加载完成，songs=', state.library?.songs.length)
      }
      log('开始 scanFolder，folderPath=', dir)
      const n = await scanFolder(dir)
      log('scanFolder 完成，新增歌曲数=', n)
    }
    void run().catch((e) => log('扫描异常:', e))
  }

  global.app_event.on(
    'download_task_add',
    (task: { id?: string; filePath?: string; musicInfo?: { name?: string } }) => {
      log('收到 download_task_add（点击下载）task=', JSON.stringify(task).slice(0, 300))
      tryTrigger('download_task_add')
    }
  )

  global.app_event.on(
    'download_status_update',
    (payload: { id: string; status: string; errorMsg?: string }) => {
      log('收到 download_status_update payload=', JSON.stringify(payload))
      if (payload.status === 'completed') tryTrigger('download_status_update(completed)', true)
    }
  )
}
registerDownloadAutoUpdate()
