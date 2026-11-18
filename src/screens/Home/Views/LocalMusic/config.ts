import type { Message } from '@/lang'

/**
 * 扫描时的音频后缀白名单（`scanTree` 用它筛文件，是**唯一判据**）。
 *
 * ⚠️ 2026-11-18 移除 `mp4`：用户报「扫描完直接崩」，抓日志定位到
 * `/storage/emulated/0/Movies/MyMvs/周杰伦 - 晴天 [...].mp4` —— 就是靠这一项
 * 把 MV 视频当歌曲扫进曲库的（`.mp4` 后缀无法区分「视频」和「音频型 mp4」）。
 * 音频型 mp4 请用 `.m4a`（同一容器，后缀独立，不会混进 MV）。
 */
const LOCAL_MUSIC_AUDIO_EXTS = [
  'mp3',
  'flac',
  'wav',
  'm4a',
  'aac',
  'ogg',
  'opus',
  'ape',
  'wma',
] as const

export const LOCAL_MUSIC_AUDIO_RXP = new RegExp(`\\.(${LOCAL_MUSIC_AUDIO_EXTS.join('|')})$`, 'i')

export const LOCAL_LIBRARY_VERSION = 1

export const LOCAL_LIBRARY_STORAGE_KEY = 'local_music_library'

export const LM_SETTING_KEYS = {
  onlyScanFolders: 'common.localMusic.onlyScanFolders',
  scanFolders: 'common.localMusic.scanFolders',
  blockFolders: 'common.localMusic.blockFolders',
  blockEnabled: 'common.localMusic.blockEnabled',
  enableDurationFilter: 'common.localMusic.enableDurationFilter',
  minDuration: 'common.localMusic.minDuration',
  useMediaStore: 'common.localMusic.useMediaStore',
} as const

export const LOCAL_MUSIC_DEFAULT_MIN_DURATION = 60

export const LOCAL_MUSIC_LIST_ID = 'local_music'

export type LocalMusicSortType = 'name' | 'artist' | 'album' | 'duration' | 'time'

export const LOCAL_MUSIC_SORT_ORDER: LocalMusicSortType[] = [
  'time',
  'name',
  'artist',
  'album',
  'duration',
]

export const LOCAL_MUSIC_SORT_KEY_TEXT: Record<LocalMusicSortType, keyof Message> = {
  name: 'local_music_sort_name',
  artist: 'local_music_sort_artist',
  album: 'local_music_sort_album',
  duration: 'local_music_sort_duration',
  time: 'local_music_sort_time',
}
