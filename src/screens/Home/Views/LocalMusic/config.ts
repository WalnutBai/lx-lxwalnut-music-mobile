import type { Message } from '@/lang'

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

export type LocalAlbumSortType = 'name' | 'artist' | 'duration' | 'time'

export const LOCAL_ALBUM_SORT_ORDER: LocalAlbumSortType[] = ['name', 'artist', 'duration', 'time']

export const LOCAL_ALBUM_SORT_KEY_TEXT: Record<LocalAlbumSortType, keyof Message> = {
  name: 'local_music_sort_name',
  artist: 'local_music_sort_artist',
  duration: 'local_music_sort_duration',
  time: 'local_music_sort_time',
}

export type LocalArtistSortType = 'name' | 'duration' | 'time'

export const LOCAL_ARTIST_SORT_ORDER: LocalArtistSortType[] = ['name', 'duration', 'time']

export const LOCAL_ARTIST_SORT_KEY_TEXT: Record<LocalArtistSortType, keyof Message> = {
  name: 'local_music_sort_name',
  duration: 'local_music_sort_duration',
  time: 'local_music_sort_time',
}
