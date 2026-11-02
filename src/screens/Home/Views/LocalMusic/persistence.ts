import { saveData, getData, removeData } from '@/plugins/storage'
import { LOCAL_LIBRARY_STORAGE_KEY, LOCAL_LIBRARY_VERSION } from './config'
import type { LocalLibrary, ScanResult } from './types'

export const saveLibrary = async (result: ScanResult): Promise<void> => {
  const library: LocalLibrary = {
    version: LOCAL_LIBRARY_VERSION,
    updatedAt: Date.now(),
    songs: result.songs,
    folders: result.folders,
    albums: result.albums,
    artists: result.artists,
  }
  await saveData(LOCAL_LIBRARY_STORAGE_KEY, library)
}

export const getLibrary = async (): Promise<LocalLibrary | null> => {
  const library = await getData<LocalLibrary>(LOCAL_LIBRARY_STORAGE_KEY)
  if (!library) return null
  if (library.version !== LOCAL_LIBRARY_VERSION) return null
  return library
}

export const clearLibrary = async (): Promise<void> => {
  await removeData(LOCAL_LIBRARY_STORAGE_KEY)
}
