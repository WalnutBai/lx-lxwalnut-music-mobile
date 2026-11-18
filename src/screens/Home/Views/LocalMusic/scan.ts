import { NativeModules } from 'react-native'
import { readDir, getExternalStoragePaths } from '@/utils/fs'
import { readMetadata } from '@/utils/localMediaMetadata'
import { readAudioQuality, classifyLocalQuality } from '@/utils/localAudioQuality'
import settingState from '@/store/setting/state'
import { checkStoragePermissions } from '@/utils/tools'
import { LOCAL_MUSIC_AUDIO_RXP, LM_SETTING_KEYS, LOCAL_MUSIC_DEFAULT_MIN_DURATION } from './config'
import { getLocalDownloadDir } from './utils'
import { canScanOwnDownloadDir, isAncestorOrSelf, isBlocked, planScan } from './scanPlan'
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

// 与 `config.ts` 的 `LOCAL_MUSIC_AUDIO_EXTS` 保持一致（2026-11-18 去掉了 mp4，MV 不再当歌曲）
const nameWithoutExt = (filePath: string) =>
  nameOf(filePath).replace(/\.(mp3|flac|wav|m4a|aac|ogg|opus|ape|wma)$/i, '')

const nameOf = (filePath: string) => {
  const s = filePath.split('/')
  return s[s.length - 1] ?? ''
}

// 路径判定/扫描根规划统一放在 `./scanPlan`（纯函数，可被 Node 单测覆盖）

const parseAudioFile = async (
  path: string,
  size: number,
  fileTime: number,
  enableDurationFilter: boolean,
  minDuration: number
): Promise<LocalSong | null> => {
  try {
    /*
      ⚠️ 扫描阶段**不再抽取封面**（2026-11-18：用户报「扫描完直接崩」）。
      原来这里对每个文件都调 `readPic(path)`：原生把内嵌封面解出来再写一张 jpg 到
      `files/local-media-covers/`，8 个 worker 并发跑几千首 —— 解码几千张 512×512 位图，
      原生内存/磁盘双爆，正是「扫完就崩」最可能的源头；而且这份工作时序上没必要：
      列表/详情/网格三种封面渲染（`LocalSongRow`、`LocalGridCard`、`LocalCover`）都走
      `useLocalCover()`，它在 `picUrl` 为空时自己 `readPic(path)` 懒加载，滚动到哪张取哪张。
      所以这里只留 `picUrl: ''`，封面按需提取。
    */
    const [metadata, quality] = await Promise.all([readMetadata(path), readAudioQuality(path)])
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
      // 封面留空：由 `useLocalCover` 在列表渲染时按需 `readPic` 提取（见上方注释）
      picUrl: '',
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
  // 规则与 planScan 同源（见 ./scanPlan）：白名单为空 / 白名单显式含它 / 全盘模式未被排除
  return canScanOwnDownloadDir({
    onlyScanFolders: !!setting[LM_SETTING_KEYS.onlyScanFolders],
    scanFolders: setting[LM_SETTING_KEYS.scanFolders] || [],
    blockFolders: setting[LM_SETTING_KEYS.blockFolders] || [],
    blockEnabled: !!setting[LM_SETTING_KEYS.blockEnabled],
    ownDownloadDir: getLocalDownloadDir(),
  })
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

  /*
    扫描根的规划全部交给 `planScan`（纯函数，见 ./scanPlan，有 Node 单测覆盖）：
    · 勾「仅扫描的文件夹」+ 列表为空 → 下载目录就是默认根（UI 文案「为空默认下载路径」）
    · 勾 + 列表非空 → 只扫白名单，下载目录被扣掉（除非用户显式列出它）
    · 不勾 → 全盘根，仅按「排除文件夹」跳过
  */
  const plan = planScan({
    onlyScanFolders: !!onlyScanFolders,
    scanFolders,
    blockFolders,
    blockEnabled: !!blockEnabled,
    ownDownloadDir,
    externalRoots: onlyScanFolders
      ? []
      : (await getExternalStoragePaths().catch(() => [])).filter((r) => r),
  })
  const { baseRoots, ownExcluded, ownNeedForced, treeBlockFolders, treeSkipBlocked, skipBlocked } =
    plan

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
        // 补扫自身目录时也要遵守用户的「排除文件夹」配置（原来写死 false，等于绕过）
        { blockFolders, skipBlocked, enableDurationFilter, minDuration },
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
          // 白名单判定必须用「实际生效的根」（列表为空时是下载目录），否则 MediaStore 结果会被全过滤
          const inWhitelist = baseRoots.some((root) => isAncestorOrSelf(root, item.path))
          if (!inWhitelist) continue
        } else if (skipBlocked && isBlocked(item.path, blockFolders)) {
          continue
        }
        const duration = item.duration ?? 0
        if (enableDurationFilter && duration > 0 && duration < minDuration) continue
        // 封面同样不在这里取（理由见 `parseAudioFile` 顶部注释）：几千首逐个 `getAlbumArt`
        // 是扫描尾段最重的一段原生调用，交给 `useLocalCover` 按需提取。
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
          picUrl: '',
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
