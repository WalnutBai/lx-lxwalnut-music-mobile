// 本地音乐库持久化（扫描结果缓存，切换 Tab 直接读缓存无需重复解析）
import { saveData, getData, removeData } from '@/plugins/storage'
import { LOCAL_LIBRARY_STORAGE_KEY, LOCAL_LIBRARY_VERSION } from './config'
import type { LocalLibrary, ScanResult } from './types'

/** 保存扫描结果到本地 */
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

/** 读取缓存的曲库（版本不匹配或无缓存返回 null） */
export const getLibrary = async (): Promise<LocalLibrary | null> => {
  const library = await getData<LocalLibrary>(LOCAL_LIBRARY_STORAGE_KEY)
  if (!library) return null
  if (library.version !== LOCAL_LIBRARY_VERSION) return null
  return library
}

/** 清空本地曲库缓存 */
export const clearLibrary = async (): Promise<void> => {
  await removeData(LOCAL_LIBRARY_STORAGE_KEY)
}
