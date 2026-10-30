// 本地音乐库常量与设置 key
import type { Message } from '@/lang'

/** 本软件支持解码的音频扩展名（其余格式直接跳过） */
export const LOCAL_MUSIC_AUDIO_EXTS = [
  'mp3',
  'flac',
  'wav',
  'm4a',
  'aac',
  'ogg',
  'opus',
  'ape',
  'wma',
  'mp4',
] as const

/** 音频扩展名正则（用于文件过滤，大小写不敏感） */
export const LOCAL_MUSIC_AUDIO_RXP = new RegExp(`\\.(${LOCAL_MUSIC_AUDIO_EXTS.join('|')})$`, 'i')

/** 曲库数据持久化版本（数据结构变更时自增，触发重新分组） */
export const LOCAL_LIBRARY_VERSION = 1

/** 曲库持久化存储 key */
export const LOCAL_LIBRARY_STORAGE_KEY = 'local_music_library'

/** 设置 key */
export const LM_SETTING_KEYS = {
  /** 仅扫描文件夹（开启后只读自定义文件夹白名单，忽略排除配置） */
  onlyScanFolders: 'common.localMusic.onlyScanFolders',
  /** 自定义文件夹白名单 */
  scanFolders: 'common.localMusic.scanFolders',
  /** 屏蔽目录 */
  blockFolders: 'common.localMusic.blockFolders',
  /** 排除文件夹开关（仅全盘扫描模式生效，开启后跳过屏蔽目录） */
  blockEnabled: 'common.localMusic.blockEnabled',
  /** 时长过滤开关 */
  enableDurationFilter: 'common.localMusic.enableDurationFilter',
  /** 时长过滤秒数（默认 60） */
  minDuration: 'common.localMusic.minDuration',
  /** 使用 Android 媒体库 */
  useMediaStore: 'common.localMusic.useMediaStore',
} as const

/** 时长过滤默认秒数 */
export const LOCAL_MUSIC_DEFAULT_MIN_DURATION = 60

/** 临时播放列表 id（复用现有机制，播放队列切换用） */
export const LOCAL_MUSIC_LIST_ID = 'local_music'

/** 全部歌曲排序方式（含「按时间」：文件最后修改时间从新到旧） */
export type LocalMusicSortType = 'name' | 'artist' | 'album' | 'duration' | 'time'

// 「按时间」放最高位（用户 2026-08-04 要求：时间排序在面板最上方、且为默认排序）
export const LOCAL_MUSIC_SORT_ORDER: LocalMusicSortType[] = ['time', 'name', 'artist', 'album', 'duration']

/**
 * 排序项 → 文案 key。
 * ⚠️ 类型必须是 `keyof Message` 而不是 `string`：`index.tsx` 里是 `t(LOCAL_MUSIC_SORT_KEY_TEXT[s])`，
 * 若这里是 `Record<..., string>`，`t()` 的入参类型收不住（HEAD 上一直有一条 TS2345，2026-10-30 顺手收掉）。
 */
export const LOCAL_MUSIC_SORT_KEY_TEXT: Record<LocalMusicSortType, keyof Message> = {
  name: 'local_music_sort_name',
  artist: 'local_music_sort_artist',
  album: 'local_music_sort_album',
  duration: 'local_music_sort_duration',
  time: 'local_music_sort_time',
}
