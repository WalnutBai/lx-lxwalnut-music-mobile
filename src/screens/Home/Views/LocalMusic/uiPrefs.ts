import { getData, saveData } from '@/plugins/storage'
import type { LocalMusicSortType } from './config'

const UI_PREFS_KEY = 'local_music_ui_prefs'

interface LocalMusicUIPrefs {
  allShowIndex: boolean
  albumsViewMode: 'grid' | 'list'
  artistsViewMode: 'grid' | 'list'
  sortType: LocalMusicSortType
  sortOrder: 'asc' | 'desc'
}

const SORT_TYPES: LocalMusicSortType[] = ['name', 'artist', 'album', 'duration', 'time']

const defaultPrefs: LocalMusicUIPrefs = {
  allShowIndex: false,
  albumsViewMode: 'list',
  artistsViewMode: 'list',
  sortType: 'time',
  sortOrder: 'asc',
}

let prefs: LocalMusicUIPrefs = { ...defaultPrefs }
let loaded = false

export const getUIPrefs = (): LocalMusicUIPrefs => prefs

export const isUIPrefsLoaded = (): boolean => loaded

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
