import { useEffect, useState } from 'react'
import Event from '@/event/Event'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { unlink, stat } from '@/utils/fs'
import { checkStoragePermissions } from '@/utils/tools'
import { findOnlineCoverUrl } from '@/core/music'
import { LOCAL_LIBRARY_VERSION, LM_SETTING_KEYS, LOCAL_MUSIC_DEFAULT_MIN_DURATION } from './config'
import type { LocalLibrary, LocalSong, ScanProgress, ScanResult } from './types'
import {
  getLibrary,
  saveLibrary,
  clearLibrary as clearPersistence,
  getDedupeRemovedPaths,
  saveDedupeRemovedPaths,
} from './persistence'
import {
  scanLibrary,
  scanFolderTree,
  groupSongs,
  isOwnDownloadDirScannable,
  SCAN_PERMISSION_DENIED,
} from './scan'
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

let scanToken = 0

let dedupeRemoved: Set<string> | null = null

const loadDedupeRemoved = async (): Promise<Set<string>> => {
  if (dedupeRemoved) return dedupeRemoved
  dedupeRemoved = new Set(await getDedupeRemovedPaths())
  return dedupeRemoved
}

const dropDedupeRemoved = (songs: LocalSong[], removed: Set<string>): LocalSong[] =>
  removed.size ? songs.filter((s) => !removed.has(s.path)) : songs

const persistDedupeRemoved = async (paths: string[]): Promise<void> => {
  if (!paths.length) return
  const removed = await loadDedupeRemoved()
  let added = 0
  for (const p of paths) {
    if (removed.has(p)) continue
    removed.add(p)
    added++
  }
  if (!added) return
  await saveDedupeRemovedPaths([...removed]).catch(() => {})
  console.log('LOCAL_DEDUPE event=persisted added=', added, 'total=', removed.size)
}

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
  // 先把已保存的曲库读进内存：下面「扫描结果为 0 首不覆盖」的保护要靠 state.library 判断，
  // 否则冷启动直接点「全盘扫描」时 prevSongCount 恒为 0，保护会失效。
  // 读失败也不能让整个扫描 reject（会绕过下面 phase:'error' 的上报）。
  if (!state.loaded) await loadLibraryFromCache().catch(() => null)
  if (!(await checkStoragePermissions())) {
    state.scanProgress = {
      phase: 'error',
      count: 0,
      currentPath: '',
      error: SCAN_PERMISSION_DENIED,
    }
    localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
    return null
  }
  if (state.isScanning) return null
  const token = ++scanToken
  state.isScanning = true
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
  const isStale = () => token !== scanToken
  try {
    const result = await scanLibrary((p) => {
      if (isStale()) return
      emitProgress(p)
    })
    if (isStale()) return null
    const removedPaths = await loadDedupeRemoved()
    if (isStale()) return null
    const keptSongs = dropDedupeRemoved(result.songs, removedPaths)
    if (keptSongs.length !== result.songs.length) {
      console.log(
        'LOCAL_DEDUPE event=filtered_on_scan dropped=',
        result.songs.length - keptSongs.length
      )
    }
    const scanResult: ScanResult =
      keptSongs.length === result.songs.length
        ? result
        : { songs: keptSongs, ...groupSongs(keptSongs) }
    /*
      「扫到 0 首」不覆盖已有曲库。
      扫描根配置错误（例如勾了「仅扫描的文件夹」但列表为空）、权限被临时拒绝、
      目录刚被清空等情况都会让整库扫描返回 0 首；直接落盘等于把用户之前扫好的曲库清空。
      这里保留旧库并把结果标记为 done（数量仍是旧库大小），只打日志提示。
    */
    const prevSongCount = state.library?.songs.length ?? 0
    if (scanResult.songs.length === 0 && prevSongCount > 0) {
      console.warn(
        `LOCAL_SCAN event=empty_result_ignored kept=${prevSongCount} reason=scan_returned_zero`
      )
      state.scanProgress = { phase: 'done', count: prevSongCount, currentPath: '' }
      localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
      return null
    }
    const library = buildLibrary(scanResult)
    state.library = library
    state.lastScanAt = Date.now()
    await saveLibrary(scanResult)
    localMusicEvent.emit('libraryUpdated', state.library)
    state.scanProgress = { phase: 'done', count: scanResult.songs.length, currentPath: '' }
    localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
    void fillMissingCtimes()
    return scanResult
  } catch (error: any) {
    if (isStale()) return null
    state.scanProgress = { phase: 'error', count: 0, currentPath: '', error: error?.message ?? '' }
    localMusicEvent.emit('scanUpdated', { ...state.scanProgress })
    return null
  } finally {
    if (!isStale()) state.isScanning = false
  }
}

export const cancelScan = () => {
  if (!state.isScanning) return
  scanToken++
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
    `[LOCAL][quality] ${reason} | judged=${quality} | raw mime=${raw.mime} bitRate=${raw.bitRate} sampleRate=${raw.sampleRate} bitDepth=${raw.bitDepth} channels=${raw.channels} | prevQuality=${s.quality ?? 'none'} ${changed ? '-> updated' : '-> unchanged'} | ${s.name}`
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
        const changed = await readQualityWithLog(target, 'backfill')
        if (changed) touched.add(s.id)
      } catch {
        console.log(`LOCAL_QUALITY event=backfill_error song=${target.name} path=${target.path}`)
      }
    }
    if (!touched.size) {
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
        const changed = await readQualityWithLog(target, 'manual_recheck')
        if (changed) touched.add(s.id)
      } catch {
        console.log(
          `LOCAL_QUALITY event=manual_rescan_error song=${target.name} path=${target.path}`
        )
      }
    }
    if (!touched.size) {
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
    return touched.size
  } finally {
    qualityFillStarted = false
  }
}

let folderScanning = false
let pendingFolderPath: string | null = null

export const scanFolder = async (
  folderPath: string
): Promise<{ added: number; denied: boolean; queued?: boolean }> => {
  if (!folderPath) return { added: 0, denied: false }
  if (!(await checkStoragePermissions())) {
    console.log('LOCAL_SCAN event=skipped reason=permission_denied path=', folderPath)
    return { added: 0, denied: true }
  }
  if (folderScanning) {
    pendingFolderPath = folderPath
    console.log('LOCAL_SCAN event=queued path=', folderPath)
    return { added: 0, denied: false, queued: true }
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
    const removedPaths = await loadDedupeRemoved()
    const newSongs = dropDedupeRemoved(
      await scanFolderTree(folderPath, { enableDurationFilter, minDuration }),
      removedPaths
    )
    if (!state.library) {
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
      void fillMissingCtimes()
      return { added: newSongs.length, denied: false }
    }
    console.log(
      'LOCAL_SCAN event=merge_started current=',
      state.library.songs.length,
      '| incoming=',
      newSongs.length
    )
    const byPath = new Map(state.library.songs.map((s) => [s.path, s]))
    let added = 0
    let changed = 0
    for (const s of newSongs) {
      const exist = byPath.get(s.path)
      if (exist) {
        if (
          exist.name !== s.name ||
          exist.singer !== s.singer ||
          exist.album !== s.album ||
          exist.albumKey !== s.albumKey ||
          exist.duration !== s.duration ||
          exist.size !== s.size ||
          exist.ctime !== s.ctime ||
          exist.picUrl !== s.picUrl
        ) {
          exist.name = s.name
          exist.singer = s.singer
          exist.album = s.album
          exist.albumKey = s.albumKey
          exist.duration = s.duration
          exist.size = s.size
          exist.ctime = s.ctime
          exist.picUrl = s.picUrl
          changed++
        }
      } else {
        byPath.set(s.path, s)
        added++
      }
    }
    if (!added && !changed) {
      return { added: 0, denied: false }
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
    console.log(
      'LOCAL_SCAN event=merge_finished added=',
      added,
      '| changed=',
      changed,
      '| total=',
      songs.length
    )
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
    void fillMissingCtimes()
    return { added, denied: false }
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
  const removedPaths: string[] = []
  let removedCount = 0
  for (const s of state.library.songs) {
    const ext = (s.path.match(/\.([a-zA-Z0-9]+)$/)?.[1] || '').toLowerCase()
    const key = [ext, s.name, s.size].join('\u0001')
    if (seen.has(key)) {
      removedCount++
      removedPaths.push(s.path)
      console.log(`LOCAL_DEDUPE event=removed index=${removedCount} song=${s.name} path=${s.path}`)
      continue
    }
    seen.add(key)
    keep.push(s)
  }
  if (!removedCount) {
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
  await persistDedupeRemoved(removedPaths)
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
      log(`${trigger} trigger_throttled (already triggered within 10s)`)
      return
    }
    lastAt = now
    // 自身下载目录被「仅扫描的文件夹 / 排除文件夹」排除时，下载完成也别自动把它扫进曲库，
    // 否则等于绕过用户的扫描规则（2026-11-07 用户要求）
    if (!isOwnDownloadDirScannable()) {
      log(`${trigger} own_dir_excluded, skip`)
      return
    }
    const dir = getLocalDownloadDir()
    log(`${trigger} trigger_scan (force=${force}), download_dir=`, dir)
    if (!dir) {
      log('download_dir_empty, skip')
      return
    }
    const run = async () => {
      if (!state.library) {
        log('library_not_loaded, loadLibraryFromCache first')
        await loadLibraryFromCache()
        // TS 会把 state.library 收窄成 null（不知道 await 期间被赋值），这里显式取一次
        log('library_loaded songs=', (state.library as LocalLibrary | null)?.songs.length)
      }
      log('scan_folder_start folderPath=', dir)
      const outcome = await scanFolder(dir)
      log('scan_folder_done added=', outcome.added, 'denied=', outcome.denied)
    }
    void run().catch((e) => log('scan_error:', e))
  }

  global.app_event.on(
    'download_task_add',
    (task: { id?: string; filePath?: string; musicInfo?: { name?: string } }) => {
      log('received download_task_add (tap download) task=', JSON.stringify(task).slice(0, 300))
      tryTrigger('download_task_add')
    }
  )

  global.app_event.on(
    'download_status_update',
    (payload: { id: string; status: string; errorMsg?: string }) => {
      log('received download_status_update payload=', JSON.stringify(payload))
      if (payload.status === 'completed') tryTrigger('download_status_update(completed)', true)
    }
  )

  /*
    下载路径变更后立刻对**新目录**做一次扫描。
    原来只在「下载完成」时触发，用户改完路径、新目录里已有的歌要等到下次下载才会出现，
    很容易被当成「扫描不到歌曲」。
  */
  global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>) => {
    if (!keys.includes('download.path')) return
    log('download_path_changed, rescan new dir')
    tryTrigger('download_path_changed', true)
  })
}
registerDownloadAutoUpdate()
