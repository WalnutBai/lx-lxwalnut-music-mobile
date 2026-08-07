// 本地音乐库状态管理（state + action + hooks，事件驱动）
import { useEffect, useState } from 'react'
import Event from '@/event/Event'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { unlink, stat } from '@/utils/fs'
import { findMusic } from '@/utils/musicSdk'
import { handleGetOnlinePicUrl } from '@/core/music'
import { toNewMusicInfo } from '@/utils'
import musicSdk from '@/utils/musicSdk'
import { LOCAL_LIBRARY_VERSION, LM_SETTING_KEYS, LOCAL_MUSIC_DEFAULT_MIN_DURATION } from './config'
import type { LocalLibrary, LocalSong, ScanProgress, ScanResult } from './types'
import { getLibrary, saveLibrary, clearLibrary as clearPersistence } from './persistence'
import { scanLibrary, scanFolderTree, groupSongs } from './scan'
import { getLocalDownloadDir } from './utils'
import { readAudioQuality, classifyLocalQuality } from '@/utils/localAudioQuality'

/** 本地音乐库专用事件总线 */
export const localMusicEvent = new Event()

interface LocalMusicState {
  /** 曲库数据（null = 未加载） */
  library: LocalLibrary | null
  /** 是否已从缓存加载过 */
  loaded: boolean
  /** 是否正在扫描 */
  isScanning: boolean
  /** 扫描进度 */
  scanProgress: ScanProgress | null
  /** 最近一次扫描完成时间 */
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

/** 从缓存加载曲库（应用启动/进入页面时调用）
 * 幂等：state 是模块级常驻内存，加载过一次后再次进入页面直接返回内存数据，
 * 不再重复读取 AsyncStorage 全量缓存（修复「每次进入页面全量重载数据导致卡顿」） */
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

/** 启动扫描（进度回调在 store 层节流，最多约 10 次/秒） */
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

/** 取消扫描 */
export const cancelScan = () => {
  if (!state.isScanning) return
  scanCanceled = true
  state.isScanning = false
  localMusicEvent.emit('scanUpdated', { ...(state.scanProgress ?? { phase: 'done', count: 0, currentPath: '' }) })
}

/** 清空本地曲库缓存 */
export const clearLibraryData = async () => {
  await clearPersistence()
  state.library = null
  state.lastScanAt = 0
  localMusicEvent.emit('libraryUpdated', null)
}

/** 本地音乐库是否已加载（用户使用过本地音乐；下载后自动热更新的前提） */
export const isLocalLibraryLoaded = (): boolean => !!state.library

let ctimeFillStarted = false

/**
 * 后台补全缺失的文件修改时间（旧扫描缓存无 ctime 字段 → 排序时全为 0 导致「按时间」乱序）：
 * 逐个 stat 读取 lastModified，更新内存 + 持久化 + 广播；幂等（无缺失时直接返回，不重复跑）。
 * 避免并发重复执行（进入页面/切 Tab 多次触发）。
 */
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
      } catch {
        // 文件不存在/无权限等，跳过（下次进入仍会尝试补全）
      }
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
    await saveLibrary({ songs, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists })
    localMusicEvent.emit('libraryUpdated', library)
  } finally {
    ctimeFillStarted = false
  }
}

let qualityFillStarted = false

/** 带日志的单曲音质检测（调试用）：输出原生读取到的原始参数 + 分类结果 + 与已有档位对比 */
const readQualityWithLog = async (s: LocalSong, reason: string): Promise<boolean> => {
  const raw = await readAudioQuality(s.path)
  if (!raw) {
    console.log(`[本地音质] ${reason} ｜ 读取失败/无有效音频轨 ｜ ${s.name} ｜ ${s.path}`)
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

/**
 * 后台补全旧扫描缓存缺失的真实音质（新加入的音质字段）：逐个 readAudioQuality 读取
 * 采样率/位深/声道并分类档位；幂等（全部已有音质则直接返回）。不阻塞首次渲染。
 */
export const fillMissingQualities = async (): Promise<void> => {
  if (qualityFillStarted || !state.library) return
  const missing = state.library.songs.filter((s) => !s.quality && s.path)
  if (!missing.length) {
    console.log(`[本地音质] 回填跳过：全部歌曲已有音质（${state.library.songs.length} 首）`)
    return
  }
  console.log(`[本地音质] 回填开始：缺音质 ${missing.length} 首（共 ${state.library.songs.length} 首）`)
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
        // 文件不存在/无权限：跳过，下次进入仍会尝试
        console.log(`[本地音质] 回填异常 ｜ ${target.name} ｜ ${target.path}`)
      }
    }
    if (!touched.size) {
      console.log('[本地音质] 回填结束：0 首有变化')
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
    await saveLibrary({ songs, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists })
    localMusicEvent.emit('libraryUpdated', library)
    console.log(`[本地音质] 回填结束：更新 ${touched.size} 首`)
  } finally {
    qualityFillStarted = false
  }
}

/**
 * 调试用：手动触发一次全量音质重检（不跳过已有音质的歌曲，逐首强制重读并打日志）。
 * 用于排查「本地歌曲音质识别是否正确」，供 DebugPanel 按钮调用。
 * 返回更新的歌曲数。
 */
export const recheckAllQualities = async (): Promise<number> => {
  if (qualityFillStarted || !state.library) return 0
  console.log(`[本地音质] 手动重检开始：共 ${state.library.songs.length} 首`)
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
        console.log(`[本地音质] 手动重检异常 ｜ ${target.name} ｜ ${target.path}`)
      }
    }
    if (!touched.size) {
      console.log('[本地音质] 手动重检结束：0 首有变化')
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
    await saveLibrary({ songs, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists })
    localMusicEvent.emit('libraryUpdated', library)
    console.log(`[本地音质] 手动重检结束：更新 ${touched.size} 首`)
    return touched.size
  } finally {
    qualityFillStarted = false
  }
}

let folderScanning = false
// 防并发待扫描路径：扫描进行中被挡下的请求记到这里，当前扫描结束后自动补执行
//（修复：下载完成事件触发的扫描被"正在扫描"误杀 → 新歌永远扫不到）
let pendingFolderPath: string | null = null

/**
 * 单独扫描某一个文件夹（热更新，无需全量重扫）：
 * ① 扫描该文件夹（含子目录）全部音频
 * ② 合并进曲库：已存在的歌曲按路径更新元数据，新歌曲追加
 * ③ 重新分组持久化并广播
 * 返回新增的歌曲数；扫描进行中重复调用返回 0
 */
export const scanFolder = async (folderPath: string): Promise<number> => {
  if (!folderPath) return 0
  if (folderScanning) {
    // 正在扫描中：不静默跳过，记录待扫描路径，当前扫描结束后自动补执行
    //（否则下载完成触发的扫描会被点击下载触发的扫描误杀，新歌永远进不来）
    console.log('[本地音乐热更新] scanFolder 正在扫描中，记录 pending 待扫描路径=', folderPath)
    pendingFolderPath = folderPath
    return 0
  }
  folderScanning = true
  try {
    const setting = settingState.setting
    const enableDurationFilter = setting[LM_SETTING_KEYS.enableDurationFilter] ?? true
    const minDuration = setting[LM_SETTING_KEYS.minDuration] || LOCAL_MUSIC_DEFAULT_MIN_DURATION
    console.log('[本地音乐热更新] scanFolder 开始扫描，folderPath=', folderPath, 'enableDurationFilter=', enableDurationFilter, 'minDuration=', minDuration)
    const newSongs = await scanFolderTree(folderPath, { enableDurationFilter, minDuration })
    console.log('[本地音乐热更新] scanFolder 扫描到歌曲数=', newSongs.length)
    // 曲库尚未加载：直接以扫描结果建库
    if (!state.library) {
      console.log('[本地音乐热更新] 曲库未加载，直接以扫描结果建库')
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
      // ⚠️ 先广播（UI 立即刷新），再持久化（失败静默，不影响内存态）
      console.log('[本地音乐热更新] 广播 libraryUpdated（建库），songs=', newSongs.length)
      localMusicEvent.emit('libraryUpdated', library)
      await saveLibrary({ songs: newSongs, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists }).catch(() => {})
      return newSongs.length
    }
    // 合并：按路径更新已有条目（新歌追加）
    console.log('[本地音乐热更新] scanFolder 合并，当前曲库 songs=', state.library.songs.length, '本次扫描到=', newSongs.length)
    const byPath = new Map(state.library.songs.map((s) => [s.path, s]))
    let added = 0
    for (const s of newSongs) {
      const exist = byPath.get(s.path)
      if (exist) {
        // 已存在：更新元数据（名称/歌手/专辑/时长/大小/修改时间/封面）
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
      console.log('[本地音乐热更新] 无新增歌曲（新歌数=', newSongs.length, '全部已存在或为空）')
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
    // ⚠️ 先广播（UI 立即刷新），再持久化（失败静默，不影响内存态）
    console.log('[本地音乐热更新] 合并完成，新增=', added, '广播 libraryUpdated，总 songs=', songs.length)
    localMusicEvent.emit('libraryUpdated', library)
    await saveLibrary({ songs, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists }).catch(() => {})
    return added
  } finally {
    folderScanning = false
    // 扫描结束：若期间有被挡下的待扫描请求，自动补执行（此时文件可能已写完，能扫到新歌）
    if (pendingFolderPath) {
      const p = pendingFolderPath
      pendingFolderPath = null
      console.log('[本地音乐热更新] 补执行 pending 扫描，folderPath=', p)
      void scanFolder(p).catch(() => {})
    }
  }
}

/** 从曲库移除指定歌曲（列表管理用），并重新分组持久化 */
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
  await saveLibrary({ songs, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists })
  localMusicEvent.emit('libraryUpdated', library)
}

/**
 * 从本地删除指定歌曲文件（真删文件，非仅移除曲库条目）：
 * 逐个 unlink 文件，删除成功的从曲库移除；删除失败（无权限等）保留在曲库。
 * 返回成功删除的文件数
 */
export const deleteLocalSongs = async (ids: string[]): Promise<number> => {
  if (!state.library || !ids.length) return 0
  const removedIds: string[] = []
  for (const id of ids) {
    const song = state.library.songs.find((s) => s.id === id)
    if (!song || !song.path) continue
    try {
      await unlink(song.path)
      removedIds.push(id)
    } catch {
      // 删除失败（无权限/文件被占用等）：保留该条目
    }
  }
  if (removedIds.length) await removeSongs(removedIds)
  return removedIds.length
}

/**
 * 排除重复歌曲（仅从曲库列表移除，不删文件）：
 * 判定规则 = 文件后缀 + 歌名 + 大小 完全一致，每组保留第一首。
 * ⚠️ 不包含目录/路径、不包含歌手/专辑/时长等标签元数据——目录不同的两个相同文件、或标签元数据有细微差异的文件也能正常去重。
 * 返回被排除的歌曲数
 */
export const removeDuplicateSongs = async (): Promise<number> => {
  if (!state.library) return 0
  console.log('[本地音乐去重] 开始，去重前 songs=', state.library.songs.length, '（判定口径：文件后缀+歌名+大小 完全一致）')
  const seen = new Set<string>()
  const keep: LocalSong[] = []
  let removedCount = 0
  for (const s of state.library.songs) {
    const ext = (s.path.match(/\.([a-zA-Z0-9]+)$/)?.[1] || '').toLowerCase()
    const key = [ext, s.name, s.size].join('\u0001')
    if (seen.has(key)) {
      removedCount++
      console.log(`[本地音乐去重] 移除（第 ${removedCount} 条）：${s.name} ｜ ${s.path}`)
      continue
    }
    seen.add(key)
    keep.push(s)
  }
  if (!removedCount) {
    console.log('[本地音乐去重] 无重复，移除 0 条')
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
  await saveLibrary({ songs: keep, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists })
  console.log(`[本地音乐去重] 完成：${state.library.songs.length + removedCount} → ${keep.length}，移除 ${removedCount} 条`)
  localMusicEvent.emit('libraryUpdated', library)
  return removedCount
}

/** 批量修改曲目信息（列表管理用）：只更新传入的非空字段，改后重算专辑复合 key（专辑名+歌手）并重新分组持久化 */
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
    // 专辑复合 key = 「专辑名 + 歌手」，修改后必须重算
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
  await saveLibrary({ songs, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists })
  localMusicEvent.emit('libraryUpdated', library)
}

/**
 * 将文件夹加入排除列表（黑名单）：
 * ① 写入设置 blockFolders + 打开排除开关 blockEnabled=true
 * ② 热更新：立即从曲库移除该文件夹及其子目录下全部歌曲，重新分组并持久化
 * 返回被移除的歌曲数
 */
export const blockFolder = async (folderPath: string): Promise<number> => {
  if (!folderPath) return 0
  // ① 写入排除列表设置（实时读 settingState，避免闭包过期）
  const current: string[] = settingState.setting[LM_SETTING_KEYS.blockFolders] || []
  if (!current.includes(folderPath)) {
    await updateSetting({ [LM_SETTING_KEYS.blockFolders]: [...current, folderPath] })
  }
  await updateSetting({ [LM_SETTING_KEYS.blockEnabled]: true })
  // ② 热更新：移除该文件夹及其子目录下的歌曲
  if (!state.library) return 0
  const base = folderPath.endsWith('/') ? folderPath : folderPath + '/'
  const before = state.library.songs.length
  const songs = state.library.songs.filter((s) => s.folder !== folderPath && !s.folder.startsWith(base))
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
  await saveLibrary({ songs, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists })
  localMusicEvent.emit('libraryUpdated', library)
  return before - songs.length
}

let coverScanning = false

/** 预处理歌曲信息：从文件名中拆分歌手，格式化时长 */
const preprocessSongInfo = (song: LocalSong) => {
  let name = song.name || ''
  let singer = song.singer || ''
  // 如果歌手为空且歌名包含 " - "，拆分歌名和歌手
  if (!singer && name.includes(' - ')) {
    const parts = name.split(' - ')
    name = parts[0].trim()
    singer = parts.slice(1).join(' - ').trim()
  }
  // 时长转换为 mm:ss 格式（与在线搜索结果格式一致）
  let interval = ''
  if (song.duration) {
    const dur = song.duration
    const min = Math.floor(dur / 60)
    const sec = dur % 60
    interval = `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }
  return { name, singer, interval }
}

/** 单首歌在线匹配封面（复用 WebDAV 逻辑） */
const fetchCoverForSong = async (song: LocalSong): Promise<string | null> => {
  try {
    const { name, singer, interval } = preprocessSongInfo(song)
    const searchResult = await findMusic({
      name,
      singer,
      albumName: song.album || '',
      interval,
      source: 'mg',
    })
    if (searchResult.length === 0) return null
    const rawMatched = searchResult[0]
    // 优先使用搜索结果中已有的 img 字段
    const directImg = (rawMatched as any).img || (rawMatched as any).meta?.picUrl
    if (directImg && typeof directImg === 'string' && directImg.startsWith('http')) {
      return directImg
    }
    // 否则通过 getPic 获取
    const converted = toNewMusicInfo(rawMatched)
    const matched = (converted || rawMatched) as LX.Music.MusicInfoOnline
    if (!musicSdk[matched.source]?.getPic) return null
    const result = await handleGetOnlinePicUrl({
      musicInfo: matched,
      isRefresh: true,
      onToggleSource: () => {},
      allowToggleSource: false,
    })
    return result.url || null
  } catch {
    return null
  }
}

/**
 * 扫描封面：为没有封面（picUrl 为空）的本地歌曲在线匹配封面
 * 并发批量处理（每批 5 首同时请求），大幅提升扫描速度
 */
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
    // 并发批量处理：每批 5 首同时请求
    const BATCH_SIZE = 5
    for (let i = 0; i < noCoverSongs.length; i += BATCH_SIZE) {
      const batch = noCoverSongs.slice(i, i + BATCH_SIZE)
      const results = await Promise.allSettled(
        batch.map((song) => fetchCoverForSong(song))
      )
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
    // 持久化并广播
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
      await saveLibrary({ songs, folders: grouped.folders, albums: grouped.albums, artists: grouped.artists })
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

/** Hook：曲库 */
export const useLocalLibrary = (): LocalLibrary | null => {
  const [library, setLibrary] = useState<LocalLibrary | null>(state.library)
  useEffect(() => {
    const handleUpdate = () => {
      console.log('[本地音乐热更新] useLocalLibrary 收到 libraryUpdated，songs=', state.library?.songs.length)
      setLibrary(state.library)
    }
    localMusicEvent.on('libraryUpdated', handleUpdate)
    return () => {
      localMusicEvent.off('libraryUpdated', handleUpdate)
    }
  }, [])
  return library
}

/** Hook：扫描状态 */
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
      setScanState({ isScanning: state.isScanning, scanProgress: state.scanProgress, lastScanAt: state.lastScanAt })
    localMusicEvent.on('scanUpdated', handleScan)
    localMusicEvent.on('libraryUpdated', handleScan)
    return () => {
      localMusicEvent.off('scanUpdated', handleScan)
      localMusicEvent.off('libraryUpdated', handleScan)
    }
  }, [])
  return scanState
}

// —— 本地下载 ↔ 本地音乐热更新（全局注册一次，App 启动即生效）——
// 触发点：① 点击下载（download_task_add，任务创建那一刻）② 下载完成（download_status_update=completed）
// 统一 10 秒节流；只扫描自身下载目录（scanFolder 内部防并发 + 曲库合并，新歌自动并入）
// ⚠️ 贯穿式日志：从「点击下载」到「列表广播」全链路打点，供排查热更新是否生效
let autoUpdateRegistered = false
const registerDownloadAutoUpdate = () => {
  if (autoUpdateRegistered) return
  autoUpdateRegistered = true
  let lastAt = 0
  const log = (...args: any[]) => console.log('[本地音乐热更新]', ...args)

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

  // ① 点击下载那一刻（任务创建）→ 触发一次（节流）
  global.app_event.on('download_task_add', (task: { id?: string; filePath?: string; musicInfo?: { name?: string } }) => {
    log('收到 download_task_add（点击下载）task=', JSON.stringify(task).slice(0, 300))
    tryTrigger('download_task_add')
  })

  // ② 下载完成（completed）→ **强制触发**（文件已写完，此时扫才有新歌；不被 task_add 节流拦截）
  global.app_event.on('download_status_update', (payload: { id: string; status: string; errorMsg?: string }) => {
    log('收到 download_status_update payload=', JSON.stringify(payload))
    if (payload.status === 'completed') tryTrigger('download_status_update(completed)', true)
  })
}
registerDownloadAutoUpdate()
