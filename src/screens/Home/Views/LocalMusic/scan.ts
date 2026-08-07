// 本地音乐库扫描引擎
import { NativeModules } from 'react-native'
import { readDir, getExternalStoragePaths } from '@/utils/fs'
import { readMetadata, readPic } from '@/utils/localMediaMetadata'
import { readAudioQuality, classifyLocalQuality } from '@/utils/localAudioQuality'
import settingState from '@/store/setting/state'
import {
  LOCAL_MUSIC_AUDIO_RXP,
  LM_SETTING_KEYS,
  LOCAL_MUSIC_DEFAULT_MIN_DURATION,
} from './config'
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

const MediaStoreModule: {
  getAudioFiles?: () => Promise<MediaStoreAudio[]>
  getAlbumArt?: (albumId: string) => Promise<string | null>
} = (NativeModules as any).MediaStoreModule

/** 去扩展名文件名（歌名兜底） */
const nameWithoutExt = (filePath: string) =>
  nameOf(filePath).replace(/\.(mp3|flac|wav|m4a|aac|ogg|opus|ape|wma|mp4)$/i, '')

const nameOf = (filePath: string) => {
  const s = filePath.split('/')
  return s[s.length - 1] ?? ''
}

/** 判断路径是否处于屏蔽目录内 */
const isBlocked = (path: string, blockFolders: string[]) => {
  for (const b of blockFolders) {
    if (!b) continue
    const base = b.endsWith('/') ? b : b + '/'
    if (path === b || path.startsWith(base)) return true
  }
  return false
}

/** 归一化路径：去掉结尾 '/' */
const normPath = (p: string) => (p.endsWith('/') ? p.slice(0, -1) : p)

/** 判断 ancestor 是否为 path 的祖先或自身（扫描根去重叠用） */
const isAncestorOrSelf = (ancestor: string, path: string) => {
  const a = normPath(ancestor)
  const p = normPath(path)
  return p === a || p.startsWith(a + '/')
}

/** 扫描根去重叠：保留较短（更可能是祖先）的根，丢弃被其它根包含的子孙根，
 * 防止「父目录 + 子目录」同时作为扫描根导致子目录被扫两次 */
const dedupRoots = (roots: string[]): string[] => {
  const sorted = [...roots].sort((x, y) => x.length - y.length)
  const result: string[] = []
  for (const r of sorted) {
    if (result.some((kept) => isAncestorOrSelf(kept, r))) continue
    result.push(r)
  }
  return result
}

/** 从文件系统条目解析单曲（自主扫描来源）；fileTime = 文件最后修改时间（毫秒）
 * 元数据与封面并行读取（IO 加速）；元数据失败时封面读取结果作废（少部分浪费可接受） */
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
    // 真实音质：原生读取的 采样率/位深/声道 + 分类档位；读取失败时 quality 缺省（由底层回填）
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
        ? `[本地音质] 扫描 ｜ 判定=${qualityInfo.quality} ｜ 原始 mime=${quality?.mime} bitRate=${quality?.bitRate} sampleRate=${quality?.sampleRate} bitDepth=${quality?.bitDepth} channels=${quality?.channels} ｜ ${name}`
        : `[本地音质] 扫描 ｜ 未检测到原始参数（quality 缺失，等待回填） ｜ ${name} ｜ ${path}`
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

/** 从歌曲列表推导文件夹/专辑/歌手分组统计 */
export const groupSongs = (
  songs: LocalSong[]
): { folders: LocalFolder[]; albums: LocalAlbum[]; artists: LocalArtist[] } => {
  const folderMap = new Map<string, LocalFolder>()
  const albumMap = new Map<string, LocalAlbum>()
  const artistMap = new Map<string, LocalArtist>()
  const artistAlbumKeys = new Map<string, Set<string>>()
  for (const s of songs) {
    // 文件夹
    let folder = folderMap.get(s.folder)
    if (!folder) {
      const p = s.folder
      const seg = p.split('/').filter(Boolean)
      folder = { path: p, name: seg[seg.length - 1] ?? p, songCount: 0 }
      folderMap.set(p, folder)
    }
    folder.songCount++
    // 专辑（专辑名+歌手复合 key）
    let album = albumMap.get(s.albumKey)
    if (!album) {
      album = { key: s.albumKey, name: s.album, artist: s.singer, songCount: 0, picUrl: s.picUrl, path: s.path }
      albumMap.set(s.albumKey, album)
    }
    album.songCount++
    if (!album.picUrl && s.picUrl) album.picUrl = s.picUrl
    if (!album.path && s.path) album.path = s.path
    // 歌手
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

/** 并发 worker 数量（IO 密集扫描：多 worker 并行遍历目录树 + 解析音频，显著提速） */
const SCAN_CONCURRENCY = 8

/**
 * 并发扫描单个目录树（含子目录），返回该目录下全部音频歌曲：
 * N 个 worker 从共享目录队列取目录并行处理（相当于多线程分工扫描，比单线程串行快数倍）。
 * skipBlocked 开启时跳过屏蔽目录；progress/countRef 用于全量扫描进度展示（单文件夹扫描不传）。
 * worker 退出条件：队列为空且无 worker 在处理中（active===0，避免 worker 空转提前退出）。
 */
const scanTree = async (
  root: string,
  opts: { blockFolders: string[]; skipBlocked: boolean; enableDurationFilter: boolean; minDuration: number },
  progress?: (p: ScanProgress) => void,
  countRef?: { count: number }
): Promise<LocalSong[]> => {
  const songs: LocalSong[] = []
  const queue: string[] = [root]
  let active = 0

  const runWorker = async () => {
    while (true) {
      const dir = queue.shift()
      if (!dir) {
        // 队列空：若还有 worker 在处理（可能正在产生新任务），稍等重试；全部空闲则结束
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
          console.log(`[本地音乐扫描][子目录] ${dir} ｜ 本目录 ${audioFiles.length} 首`)
          progress?.({ phase: 'scanning', count: countRef?.count ?? 0, currentPath: dir })
          for (const f of audioFiles) {
            progress?.({ phase: 'scanning', count: countRef?.count ?? 0, currentPath: f.path })
            const song = await parseAudioFile(f.path, f.size, f.lastModified, opts.enableDurationFilter, opts.minDuration)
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

/** 单独扫描某一个文件夹（文件夹「更多」菜单 → 扫描：热更新该文件夹，无需全量重扫） */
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
 * 执行完整扫描：
 * ① 勾选「仅扫描文件夹」→ 只读自定义文件夹白名单 + 软件自身下载目录（特权），忽略排除文件夹配置（屏蔽目录不生效）
 *    未勾选 → 全盘根目录扫描，按「排除文件夹」开关决定是否跳过屏蔽目录；软件自身下载目录不受排除影响（特权）
 * ② 音频扩展名过滤
 * ③ 时长过滤（开关开启时 duration < minDuration 丢弃）
 * ④ MediaStore 合并（开关开启时，按 path 去重取并集）
 */
export const scanLibrary = async (progress: (p: ScanProgress) => void): Promise<ScanResult> => {
  const setting = settingState.setting
  const onlyScanFolders = setting[LM_SETTING_KEYS.onlyScanFolders]
  const scanFolders = setting[LM_SETTING_KEYS.scanFolders] || []
  const blockFolders = setting[LM_SETTING_KEYS.blockFolders] || []
  const blockEnabled = setting[LM_SETTING_KEYS.blockEnabled]
  const enableDurationFilter = setting[LM_SETTING_KEYS.enableDurationFilter]
  const minDuration =
    setting[LM_SETTING_KEYS.minDuration] || LOCAL_MUSIC_DEFAULT_MIN_DURATION
  const useMediaStore = setting[LM_SETTING_KEYS.useMediaStore]
  // 软件自身下载目录：扫描特权（始终参与扫描，不受白名单/排除限制）
  const ownDownloadDir = getLocalDownloadDir()

  const songs: LocalSong[] = []
  const countRef = { count: 0 }

  // 屏蔽目录过滤仅在「未勾选仅扫描文件夹 且 排除文件夹开关开启」时生效
  const skipBlocked = !onlyScanFolders && !!blockEnabled

  // ① 自主扫描
  // 原始根集合（不含特权下载目录）：仅扫描模式取白名单；全盘模式取存储根
  const baseRaw = onlyScanFolders
    ? scanFolders.filter((r) => r)
    : (await getExternalStoragePaths().catch(() => [])).filter((r) => r)
  // 去重叠：防止「父目录 + 子目录」同时作为根被扫两次
  // （例：全盘根 /storage/emulated/0 已含 Music/LX-X Music；或白名单同时含父子目录）
  const baseRoots = dedupRoots(baseRaw)

  // 自身下载目录特权：始终至少被扫描一次；但若已被某个非屏蔽根递归覆盖，则无需重复扫描
  const ownCoveredByBase = baseRoots.some((r) => isAncestorOrSelf(r, ownDownloadDir))
  // 仅在「未被任何根覆盖」或「被覆盖但该根因排除开关会跳过它」时才单独特权扫描
  const ownNeedForced = !ownCoveredByBase || (skipBlocked && isBlocked(ownDownloadDir, blockFolders))

  for (const root of baseRoots) {
    const rootSkip = onlyScanFolders ? false : skipBlocked
    songs.push(...await scanTree(root, { blockFolders, skipBlocked: rootSkip, enableDurationFilter, minDuration }, progress, countRef))
    console.log(`[本地音乐扫描] 目录：${root} ｜ 已扫描 ${countRef.count} 首`)
  }
  if (ownNeedForced) {
    // 特权扫描：忽略排除目录（即使下载目录被加入排除列表也照扫）
    songs.push(...await scanTree(ownDownloadDir, { blockFolders, skipBlocked: false, enableDurationFilter, minDuration }, progress, countRef))
    console.log(`[本地音乐扫描] 目录：${ownDownloadDir}（特权）｜ 已扫描 ${countRef.count} 首`)
  }
  console.log(`[本地音乐扫描] 自主扫描完成：共 ${songs.length} 首`)

  // ④ MediaStore 合并（去重：媒体库条目与扫描条目按路径去重）
  // ⚠️ 媒体库条目必须遵循当前扫描模式过滤，否则「仅扫描文件夹/排除文件夹」形同虚设：
  //    仅扫描模式 → 只保留白名单目录内的媒体库条目；全盘模式 → 跳过屏蔽目录
  if (useMediaStore && MediaStoreModule?.getAudioFiles) {
    try {
      const list = await MediaStoreModule.getAudioFiles()
      const scannedPaths = new Set(songs.map((s) => s.path))
      for (const item of list) {
        if (!item || !item.path) continue
        if (scannedPaths.has(item.path)) continue
        // 按当前扫描模式过滤媒体库条目
        if (onlyScanFolders) {
          // 仅扫描模式：只保留白名单目录内的条目（含特权下载目录）
          const inWhitelist = [...scanFolders, ownDownloadDir].some((root) => {
            if (!root) return false
            return isAncestorOrSelf(root, item.path)
          })
          if (!inWhitelist) continue
        } else if (skipBlocked && isBlocked(item.path, blockFolders)) {
          // 全盘模式 + 排除开关：跳过屏蔽目录内的条目
          continue
        }
        const duration = item.duration ?? 0
        if (enableDurationFilter && duration > 0 && duration < minDuration) continue
        const albumId = item.albumId || ''
        const picUrl = albumId && MediaStoreModule.getAlbumArt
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
    } catch {
      // 媒体库查询失败不影响自主扫描结果
    }
  }

  // 扫描仅扫描：不做任何自动去重，结果原样返回（去重由用户手动「去重」按钮决定）
  // 注：扫描根已去重叠（dedupRoots）+ 媒体库按路径跳过已扫文件，同一物理文件不会重复计入

  // 分组统计
  const grouped = groupSongs(songs)

  console.log(`[本地音乐扫描] 最终扫描完成：共 ${songs.length} 首`)

  progress({ phase: 'done', count: songs.length, currentPath: '' })
  return {
    songs,
    folders: grouped.folders,
    albums: grouped.albums,
    artists: grouped.artists,
  }
}
