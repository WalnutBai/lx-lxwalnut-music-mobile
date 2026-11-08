import { NativeModules } from 'react-native'
import { readDir, getExternalStoragePaths } from '@/utils/fs'
import { readMetadata, readPic } from '@/utils/localMediaMetadata'
import { readAudioQuality, classifyLocalQuality } from '@/utils/localAudioQuality'
import settingState from '@/store/setting/state'
import { checkStoragePermissions } from '@/utils/tools'
import { LOCAL_MUSIC_AUDIO_RXP, LM_SETTING_KEYS, LOCAL_MUSIC_DEFAULT_MIN_DURATION } from './config'
import { getLocalDownloadDir } from './utils'
import type {
  LocalSong,
  LocalFolder,
  LocalAlbum,
  LocalArtist,
  ScanProgress,
  ScanResult,
  MediaStoreAudio,
} from './types'

export const SCAN_PERMISSION_DENIED = 'permission_denied'

const MediaStoreModule: {
  getAudioFiles?: () => Promise<MediaStoreAudio[]>
  getAlbumArt?: (albumId: string) => Promise<string | null>
} = (NativeModules as any).MediaStoreModule

const nameWithoutExt = (filePath: string) =>
  nameOf(filePath).replace(/\.(mp3|flac|wav|m4a|aac|ogg|opus|ape|wma|mp4)$/i, '')

const nameOf = (filePath: string) => {
  const s = filePath.split('/')
  return s[s.length - 1] ?? ''
}

const isBlocked = (path: string, blockFolders: string[]) => {
  for (const b of blockFolders) {
    if (!b) continue
    const base = b.endsWith('/') ? b : b + '/'
    if (path === b || path.startsWith(base)) return true
  }
  return false
}

const normPath = (p: string) => (p.endsWith('/') ? p.slice(0, -1) : p)

const isAncestorOrSelf = (ancestor: string, path: string) => {
  const a = normPath(ancestor)
  const p = normPath(path)
  return p === a || p.startsWith(a + '/')
}

const dedupRoots = (roots: string[]): string[] => {
  const sorted = [...roots].sort((x, y) => x.length - y.length)
  const result: string[] = []
  for (const r of sorted) {
    if (result.some((kept) => isAncestorOrSelf(kept, r))) continue
    result.push(r)
  }
  return result
}

const parseAudioFile = async (
  path: string,
  size: number,
  fileTime: number,
  enableDurationFilter: boolean,
  minDuration: number
): Promise<LocalSong | null> => {
  try {
    const [metadata, picUrl, quality] = await Promise.all([
      readMetadata(path),
      readPic(path).catch(() => ''),
      readAudioQuality(path),
    ])
    if (!metadata) return null
    const duration = metadata.interval ?? 0
    if (enableDurationFilter && duration > 0 && duration < minDuration) return null
    const name = metadata.name || nameWithoutExt(path)
    const singer = metadata.singer || ''
    const album = metadata.albumName || ''
    const folder = path.includes('/') ? path.substring(0, path.lastIndexOf('/')) : path
    const qualityInfo = quality
      ? {
          sampleRate: quality.sampleRate,
          bitDepth: quality.bitDepth,
          channels: quality.channels,
          quality: classifyLocalQuality({
            mime: quality.mime || metadata.type || '',
            bitRate: quality.bitRate,
            sampleRate: quality.sampleRate,
            bitDepth: quality.bitDepth,
            channels: quality.channels,
          }),
        }
      : { sampleRate: 0, bitDepth: 0, channels: 0, quality: undefined }
    console.log(
      qualityInfo.quality
        ? `[LOCAL][quality] scan | judged=${qualityInfo.quality} | raw mime=${quality?.mime} bitRate=${quality?.bitRate} sampleRate=${quality?.sampleRate} bitDepth=${quality?.bitDepth} channels=${quality?.channels} | ${name}`
        : `[LOCAL][quality] scan | raw_params_missing (quality missing, waiting backfill) | ${name} | ${path}`
    )
    return {
      id: path,
      name,
      singer,
      album,
      albumKey: `${album}\u0001${singer}`,
      path,
      folder,
      duration,
      size,
      ctime: fileTime,
      picUrl: picUrl || '',
      source: 'scan',
      ...qualityInfo,
    }
  } catch {
    return null
  }
}

export const groupSongs = (
  songs: LocalSong[]
): { folders: LocalFolder[]; albums: LocalAlbum[]; artists: LocalArtist[] } => {
  const folderMap = new Map<string, LocalFolder>()
  const albumMap = new Map<string, LocalAlbum>()
  const artistMap = new Map<string, LocalArtist>()
  const artistAlbumKeys = new Map<string, Set<string>>()
  for (const s of songs) {
    let folder = folderMap.get(s.folder)
    if (!folder) {
      const p = s.folder
      const seg = p.split('/').filter(Boolean)
      folder = { path: p, name: seg[seg.length - 1] ?? p, songCount: 0 }
      folderMap.set(p, folder)
    }
    folder.songCount++
    let album = albumMap.get(s.albumKey)
    if (!album) {
      album = {
        key: s.albumKey,
        name: s.album,
        artist: s.singer,
        songCount: 0,
        picUrl: s.picUrl,
        path: s.path,
      }
      albumMap.set(s.albumKey, album)
    }
    album.songCount++
    if (!album.picUrl && s.picUrl) album.picUrl = s.picUrl
    if (!album.path && s.path) album.path = s.path
    let artist = artistMap.get(s.singer)
    if (!artist) {
      artist = { name: s.singer, albumCount: 0, songCount: 0, picUrl: s.picUrl, path: s.path }
      artistMap.set(s.singer, artist)
    }
    artist.songCount++
    if (!artist.picUrl && s.picUrl) artist.picUrl = s.picUrl
    if (!artist.path && s.path) artist.path = s.path

    if (!artistAlbumKeys.has(s.singer)) artistAlbumKeys.set(s.singer, new Set())
    artistAlbumKeys.get(s.singer)!.add(s.albumKey)
  }
  for (const [name, keys] of artistAlbumKeys) {
    const artist = artistMap.get(name)
    if (artist) artist.albumCount = keys.size
  }
  return {
    folders: [...folderMap.values()],
    albums: [...albumMap.values()],
    artists: [...artistMap.values()],
  }
}

const SCAN_CONCURRENCY = 8

const scanTree = async (
  root: string,
  opts: {
    blockFolders: string[]
    skipBlocked: boolean
    enableDurationFilter: boolean
    minDuration: number
  },
  progress?: (p: ScanProgress) => void,
  countRef?: { count: number }
): Promise<LocalSong[]> => {
  if (!(await checkStoragePermissions())) throw new Error(SCAN_PERMISSION_DENIED)
  const songs: LocalSong[] = []
  const queue: string[] = [root]
  let active = 0

  const runWorker = async () => {
    while (true) {
      const dir = queue.shift()
      if (!dir) {
        if (active === 0 && queue.length === 0) break
        await new Promise((r) => setTimeout(r, 5))
        continue
      }
      active++
      try {
        if (opts.skipBlocked && isBlocked(dir, opts.blockFolders)) continue
        let entries
        try {
          entries = await readDir(dir)
        } catch {
          continue
        }
        const subDirs: string[] = []
        const audioFiles: Array<{ path: string; size: number; lastModified: number }> = []
        for (const e of entries) {
          if (e.isDirectory) subDirs.push(e.path)
          else if (e.isFile && LOCAL_MUSIC_AUDIO_RXP.test(e.name))
            audioFiles.push({ path: e.path, size: e.size ?? 0, lastModified: e.lastModified ?? 0 })
        }
        queue.push(...subDirs)
        if (audioFiles.length > 0) {
          console.log(`[LOCAL][scan][subdir] ${dir} | dir_songs=${audioFiles.length}`)
          progress?.({ phase: 'scanning', count: countRef?.count ?? 0, currentPath: dir })
          for (const f of audioFiles) {
            progress?.({ phase: 'scanning', count: countRef?.count ?? 0, currentPath: f.path })
            const song = await parseAudioFile(
              f.path,
              f.size,
              f.lastModified,
              opts.enableDurationFilter,
              opts.minDuration
            )
            if (song) {
              songs.push(song)
              if (countRef) countRef.count++
            }
          }
        }
      } finally {
        active--
      }
    }
  }

  await Promise.all(Array.from({ length: SCAN_CONCURRENCY }, () => runWorker()))
  return songs
}

export const scanFolderTree = (
  root: string,
  opts: {
    blockFolders?: string[]
    skipBlocked?: boolean
    enableDurationFilter?: boolean
    minDuration?: number
  } = {}
): Promise<LocalSong[]> =>
  scanTree(root, {
    blockFolders: opts.blockFolders ?? [],
    skipBlocked: opts.skipBlocked ?? false,
    enableDurationFilter: opts.enableDurationFilter ?? true,
    minDuration: opts.minDuration ?? LOCAL_MUSIC_DEFAULT_MIN_DURATION,
  })

/**
 * 自身下载目录当前是否允许参与扫描。
 *
 * 与 `scanLibrary` 里那段规则逐条同源（2026-11-07 用户要求）：
 * - 开启「仅扫描的文件夹」→ 不参与；
 * - 开启「排除文件夹」且排除列表命中下载目录 → 不参与。
 *
 * 给「下拉刷新」和「下载完成增量扫描」这两个只扫下载目录的入口用：
 * 它们以前无条件扫下载目录，等于把白名单/排除列表又绕过去了。
 */
export const isOwnDownloadDirScannable = (): boolean => {
  const setting = settingState.setting
  if (setting[LM_SETTING_KEYS.onlyScanFolders]) return false
  if (!setting[LM_SETTING_KEYS.blockEnabled]) return true
  return !isBlocked(getLocalDownloadDir(), setting[LM_SETTING_KEYS.blockFolders] || [])
}

export const scanLibrary = async (progress: (p: ScanProgress) => void): Promise<ScanResult> => {
  if (!(await checkStoragePermissions())) throw new Error(SCAN_PERMISSION_DENIED)
  const setting = settingState.setting
  const onlyScanFolders = setting[LM_SETTING_KEYS.onlyScanFolders]
  const scanFolders = setting[LM_SETTING_KEYS.scanFolders] || []
  const blockFolders = setting[LM_SETTING_KEYS.blockFolders] || []
  const blockEnabled = setting[LM_SETTING_KEYS.blockEnabled]
  const enableDurationFilter = setting[LM_SETTING_KEYS.enableDurationFilter]
  const minDuration = setting[LM_SETTING_KEYS.minDuration] || LOCAL_MUSIC_DEFAULT_MIN_DURATION
  const useMediaStore = setting[LM_SETTING_KEYS.useMediaStore]
  const ownDownloadDir = getLocalDownloadDir()

  const songs: LocalSong[] = []
  const countRef = { count: 0 }

  const skipBlocked = !onlyScanFolders && !!blockEnabled

  /*
    「自身下载目录」的扫描规则（2026-11-07 用户要求，替换原来的 privileged 逻辑）：
    1. 开启「仅扫描的文件夹」→ 自身目录**永远不参与**扫描，
       哪怕它正好落在某个白名单根目录里面（会被单独扣掉）；
    2. 开启「排除文件夹」且排除列表命中自身目录 → 自身目录同样不参与。

    之前的实现是反的：`ownNeedForced` 在「自身目录不在白名单里」或「被排除列表命中」时
    反而把它强制塞回来（`(privileged)` 那条日志），于是用户只加了一条白名单路径，
    扫描结果里却还混着下载目录的歌。
  */
  const ownExcluded =
    !!onlyScanFolders || (!!blockEnabled && isBlocked(ownDownloadDir, blockFolders))

  const baseRaw = onlyScanFolders
    ? scanFolders.filter((r) => r)
    : (await getExternalStoragePaths().catch(() => [])).filter((r) => r)
  const baseRoots = dedupRoots(baseRaw)

  const ownCoveredByBase = baseRoots.some((r) => isAncestorOrSelf(r, ownDownloadDir))
  // 只有「全盘扫描 + 自身目录没被排除 + 没被根目录覆盖」时才补扫自身目录
  const ownNeedForced = !ownExcluded && !ownCoveredByBase

  // 白名单模式下不套用用户的排除列表，但要把自身目录单独扣掉（规则 1）
  const treeBlockFolders = onlyScanFolders ? [ownDownloadDir] : blockFolders
  const treeSkipBlocked = onlyScanFolders ? true : skipBlocked

  for (const root of baseRoots) {
    songs.push(
      ...(await scanTree(
        root,
        {
          blockFolders: treeBlockFolders,
          skipBlocked: treeSkipBlocked,
          enableDurationFilter,
          minDuration,
        },
        progress,
        countRef
      ))
    )
    console.log(`[LOCAL][scan] dir=${root} | scanned=${countRef.count}`)
  }
  if (ownNeedForced) {
    songs.push(
      ...(await scanTree(
        ownDownloadDir,
        { blockFolders, skipBlocked: false, enableDurationFilter, minDuration },
        progress,
        countRef
      ))
    )
    console.log(`[LOCAL][scan] dir=${ownDownloadDir} (forced) | scanned=${countRef.count}`)
  } else if (ownExcluded) {
    console.log(`[LOCAL][scan] own_dir_skipped | ${ownDownloadDir}`)
  }
  console.log(`[LOCAL][scan] self_scan_done total=${songs.length}`)

  if (useMediaStore && MediaStoreModule?.getAudioFiles) {
    try {
      const list = await MediaStoreModule.getAudioFiles()
      const scannedPaths = new Set(songs.map((s) => s.path))
      for (const item of list) {
        if (!item || !item.path) continue
        if (scannedPaths.has(item.path)) continue
        // 自身下载目录：白名单模式 / 被排除命中时一律跳过（规则同上，别再拼进白名单里）
        if (ownExcluded && isAncestorOrSelf(ownDownloadDir, item.path)) continue
        if (onlyScanFolders) {
          const inWhitelist = scanFolders.some((root) => {
            if (!root) return false
            return isAncestorOrSelf(root, item.path)
          })
          if (!inWhitelist) continue
        } else if (skipBlocked && isBlocked(item.path, blockFolders)) {
          continue
        }
        const duration = item.duration ?? 0
        if (enableDurationFilter && duration > 0 && duration < minDuration) continue
        const albumId = item.albumId || ''
        const picUrl =
          albumId && MediaStoreModule.getAlbumArt
            ? await MediaStoreModule.getAlbumArt(albumId).catch(() => null)
            : null
        const folder = item.path.includes('/')
          ? item.path.substring(0, item.path.lastIndexOf('/'))
          : item.path
        songs.push({
          id: `ms_${item.id}`,
          name: item.name || nameWithoutExt(item.path),
          singer: item.singer || '',
          album: item.album || '',
          albumKey: `${item.album || ''}\u0001${item.singer || ''}`,
          path: item.path,
          folder,
          duration,
          size: item.size ?? 0,
          ctime: 0,
          picUrl: picUrl || '',
          source: 'mediaStore',
        })
        countRef.count++
      }
    } catch {}
  }

  const grouped = groupSongs(songs)

  console.log(`[LOCAL][scan] final_scan_done total=${songs.length}`)

  progress({ phase: 'done', count: songs.length, currentPath: '' })
  return {
    songs,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
  }
}
