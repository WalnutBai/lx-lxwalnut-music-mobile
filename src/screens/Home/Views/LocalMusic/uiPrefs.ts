// 本地音乐库 UI 偏好（视图模式/序号/排序记忆）：
// 专辑/歌手的「网格/列表」、全部歌曲的「封面/序号」、排序方式与正倒序，切 Tab、进页面、重启后保持。
// 根因：LocalMusic/index.tsx 是路由绑定条件渲染，切换 Tab 时组件卸载，组件内 useState 丢失。
// 方案：模块级内存 + AsyncStorage 持久化，组件挂载后异步恢复。
import { getData, saveData } from '@/plugins/storage'
import type { LocalMusicSortType } from './config'

const UI_PREFS_KEY = 'local_music_ui_prefs'

export interface LocalMusicUIPrefs {
  /** 全部歌曲：true=序号模式，false=封面模式 */
  allShowIndex: boolean
  /** 专辑：网格/列表 */
  albumsViewMode: 'grid' | 'list'
  /** 歌手：网格/列表 */
  artistsViewMode: 'grid' | 'list'
  /** 全部歌曲排序方式 */
  sortType: LocalMusicSortType
  /** 正序/倒序 */
  sortOrder: 'asc' | 'desc'
}

const SORT_TYPES: LocalMusicSortType[] = ['name', 'artist', 'album', 'duration', 'time']

const defaultPrefs: LocalMusicUIPrefs = {
  allShowIndex: false,
  albumsViewMode: 'list',
  artistsViewMode: 'list',
  // 默认排序：按时间（用户 2026-08-04 要求）
  sortType: 'time',
  sortOrder: 'asc',
}

let prefs: LocalMusicUIPrefs = { ...defaultPrefs }
let loaded = false

/** 同步读取当前偏好（未加载完成时返回默认值） */
export const getUIPrefs = (): LocalMusicUIPrefs => prefs

/** 偏好是否已从缓存加载完成（同步查询，供渲染门控使用：加载完成前不渲染子页，避免先默认后恢复的闪烁） */
export const isUIPrefsLoaded = (): boolean => loaded

/** 从缓存加载偏好（幂等：加载过一次后直接返回内存值） */
export const loadUIPrefs = async (): Promise<LocalMusicUIPrefs> => {
  if (loaded) return prefs
  const saved = await getData<Partial<LocalMusicUIPrefs>>(UI_PREFS_KEY).catch(() => null)
  if (saved && typeof saved === 'object') {
    prefs = {
      allShowIndex: typeof saved.allShowIndex === 'boolean' ? saved.allShowIndex : defaultPrefs.allShowIndex,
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

/** 更新偏好（内存立即生效 + 异步持久化） */
export const setUIPrefs = async (partial: Partial<LocalMusicUIPrefs>): Promise<void> => {
  prefs = { ...prefs, ...partial }
  await saveData(UI_PREFS_KEY, prefs).catch(() => {})
}
