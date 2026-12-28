import { getData, saveData } from '@/plugins/storage'
import type { LocalMusicSortType, LocalAlbumSortType, LocalArtistSortType } from './config'

const UI_PREFS_KEY = 'local_music_ui_prefs'

interface LocalMusicUIPrefs {
  allShowIndex: boolean
  albumsViewMode: 'grid' | 'list'
  artistsViewMode: 'grid' | 'list'
  sortType: LocalMusicSortType
  albumsSortType: LocalAlbumSortType
  artistsSortType: LocalArtistSortType
  sortOrder: 'asc' | 'desc'
}

const SORT_TYPES: LocalMusicSortType[] = ['name', 'artist', 'album', 'duration', 'time']
const ALBUM_SORT_TYPES: LocalAlbumSortType[] = ['name', 'artist', 'duration', 'time']
const ARTIST_SORT_TYPES: LocalArtistSortType[] = ['name', 'duration', 'time']

const defaultPrefs: LocalMusicUIPrefs = {
  allShowIndex: false,
  albumsViewMode: 'list',
  artistsViewMode: 'list',
  sortType: 'time',
  albumsSortType: 'name',
  artistsSortType: 'name',
  sortOrder: 'asc',
}

let prefs: LocalMusicUIPrefs = { ...defaultPrefs }
let loaded = false

export const getUIPrefs = (): LocalMusicUIPrefs => prefs

export const isUIPrefsLoaded = (): boolean => loaded

export const resetUIPrefsCache = () => {
  loaded = false
}

export const loadUIPrefs = async (): Promise<LocalMusicUIPrefs> => {
  if (loaded) return prefs
  const saved = await getData<Partial<LocalMusicUIPrefs>>(UI_PREFS_KEY).catch(() => null)
  if (saved && typeof saved === 'object') {
    prefs = {
      allShowIndex:
        typeof saved.allShowIndex === 'boolean' ? saved.allShowIndex : defaultPrefs.allShowIndex,
      albumsViewMode: saved.albumsViewMode === 'grid' ? 'grid' : 'list',
      artistsViewMode: saved.artistsViewMode === 'grid' ? 'grid' : 'list',
      sortType: SORT_TYPES.includes(saved.sortType as LocalMusicSortType)
        ? (saved.sortType as LocalMusicSortType)
        : defaultPrefs.sortType,
      albumsSortType: ALBUM_SORT_TYPES.includes(saved.albumsSortType as LocalAlbumSortType)
        ? (saved.albumsSortType as LocalAlbumSortType)
        : defaultPrefs.albumsSortType,
      artistsSortType: ARTIST_SORT_TYPES.includes(saved.artistsSortType as LocalArtistSortType)
        ? (saved.artistsSortType as LocalArtistSortType)
        : defaultPrefs.artistsSortType,
      sortOrder: saved.sortOrder === 'desc' ? 'desc' : 'asc',
    }
  }
  loaded = true
  return prefs
}

export const setUIPrefs = async (partial: Partial<LocalMusicUIPrefs>): Promise<void> => {
  prefs = { ...prefs, ...partial }
  await saveData(UI_PREFS_KEY, prefs).catch(() => {})
}
