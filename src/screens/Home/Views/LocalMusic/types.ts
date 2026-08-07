// 本地音乐库数据类型定义

/** 本地单曲 */
export interface LocalSong {
  /** 唯一 id（扫描来源=文件路径；媒体库来源=ms_+_ID） */
  id: string
  /** 歌名（无 ID3 标签时为文件名去扩展名） */
  name: string
  /** 歌手（无标签为 ''，展示时替换为「未知歌手」） */
  singer: string
  /** 专辑名（无标签为 ''，展示时替换为「未知专辑」） */
  album: string
  /** 专辑分组复合 key：「专辑名 + 歌手」，区分同名不同歌手专辑 */
  albumKey: string
  /** 文件绝对路径（播放用） */
  path: string
  /** 所属目录 */
  folder: string
  /** 时长（秒） */
  duration: number
  /** 文件大小（字节） */
  size: number
  /** 文件最后修改时间（毫秒时间戳；Android 无真实创建时间，以修改时间作为「按时间」排序依据） */
  ctime: number
  /** 封面路径（'' 表示无封面） */
  picUrl: string
  /** 来源：自主扫描 / 系统媒体库 */
  source: 'scan' | 'mediaStore'
  /** 真实采样率（Hz，0=未知；来源 MediaExtractor） */
  sampleRate?: number
  /** 真实位深（bit，0=未知；MediaExtractor 缺失时可据采样率/比特率启发式补全） */
  bitDepth?: number
  /** 声道数（0=未知） */
  channels?: number
  /** 真实音质档位（Halcon 同款判定链 → lx Quality；undefined=旧缓存未检测） */
  quality?: LX.Quality
}

/** 文件夹分组 */
export interface LocalFolder {
  path: string
  name: string
  songCount: number
}

/** 专辑分组 */
export interface LocalAlbum {
  /** 复合 key（album + 歌手） */
  key: string
  name: string
  artist: string
  songCount: number
  picUrl: string
  /** 代表歌曲路径（封面实时抽取兜底用，与播放器一致） */
  path?: string
}

/** 歌手分组 */
export interface LocalArtist {
  name: string
  albumCount: number
  songCount: number
  picUrl: string
  /** 代表歌曲路径（封面实时抽取兜底用，与播放器一致） */
  path?: string
}

/** 本地音乐库完整数据（持久化结构） */
export interface LocalLibrary {
  version: number
  updatedAt: number
  songs: LocalSong[]
  folders: LocalFolder[]
  albums: LocalAlbum[]
  artists: LocalArtist[]
}

/** 扫描进度回调 */
export interface ScanProgress {
  /** 当前已入库歌曲数 */
  count: number
  /** 当前正在遍历的目录或文件 */
  currentPath: string
  /** 阶段：scanning 扫描中 / done 完成 / error 失败 */
  phase: 'scanning' | 'done' | 'error'
  error?: string
}

/** 扫描结果状态 */
export interface ScanResult {
  songs: LocalSong[]
  folders: LocalFolder[]
  albums: LocalAlbum[]
  artists: LocalArtist[]
}

/** MediaStore 原生返回的音频条目 */
export interface MediaStoreAudio {
  id: string
  path: string
  name: string
  singer: string
  album: string
  albumId: string
  duration: number
  size: number
}
