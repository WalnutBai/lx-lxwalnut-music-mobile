import { getData, saveData, removeData } from '@/plugins/storage'
import { getPlayHistory, getPlayStats } from '@/utils/data'
import { getPlayStatsList, loadPlayStats } from '@/core/player/playStatsStore'
import { getListMusics } from '@/utils/listManage'
import { LIST_IDS } from '@/config/constant'
import musicSdk from '@/utils/musicSdk'
import { toNewMusicInfo } from '@/utils'
import { isSearchPlatformEnabled } from '@/core/onlineVisibility'

/* ---------------------------------------------------------------------------
 * 最小数据类型：核心引擎只依赖这些字段，不依赖任何全局 LX.* 命名空间。
 * ------------------------------------------------------------------------- */
export interface RecMusicInfo {
  id?: string
  name: string
  singer: string
  source?: string
  album?: string
  alias?: string
  lookupOnly?: true
  meta?: { songId?: string | number; albumName?: string; picUrl?: string | null; [k: string]: any }
  [k: string]: any
}

export interface RecPlayStatsItem {
  playedAt?: number
  playTime?: number
  musicInfo?: RecMusicInfo | null
  musicId?: string
  fingerprint?: string
  [k: string]: any
}

export type RecHistoryItem = RecPlayStatsItem

/** 核心引擎需要的全部外部能力。 */
export interface PersonalRecDeps {
  getData: <T = unknown>(key: string) => Promise<T | null>
  saveData: (key: string, value: any) => Promise<void>
  getPlayHistory: () => Promise<RecHistoryItem[]>
  getPlayStats: () => Promise<RecPlayStatsItem[]>
  loadPlayStats: () => Promise<RecPlayStatsItem[]>
  getPlayStatsList: () => RecPlayStatsItem[]
  /** 本地「我的收藏」歌单歌曲；没有收藏歌单就返回 [] */
  getLoveList: () => Promise<RecMusicInfo[]>
  /** 在指定平台搜索关键词，返回歌曲列表。source ∈ 'kg' | 'wy' | 'tx' | 'kw' */
  search: (
    source: string,
    keyword: string,
    page: number,
    limit: number,
    context?: SearchContext
  ) => Promise<RecMusicInfo[]>
}

const normalizeSongs = (list: RecMusicInfo[]): RecMusicInfo[] =>
  list.flatMap<RecMusicInfo>((song) => {
    if (!song?.source) return []
    if (song.songmid) {
      const normalized = toNewMusicInfo(song)
      return normalized ? [normalized] : []
    }
    return song.id && song.meta?.songId ? [song] : []
  })

/* ---------------------------------------------------------------------------
 * 修复 playStatsStore.compact() 造成的画像漏数据：
 * 播放统计超过 KEEP_MUSIC_INFO_SIZE(1500) 后 musicInfo 被置 null，但顶层仍保留
 * name / singer / album / source / musicId。这里在返回前按顶层字段合成 musicInfo，
 * core 无需改动即可读到完整画像。
 * ------------------------------------------------------------------------- */
const fillMusicInfo = (item: RecPlayStatsItem): RecPlayStatsItem => {
  if (!item || typeof item !== 'object') return item
  const info = item.musicInfo
  if (info != null && typeof info === 'object') return item
  const raw = item as any
  const name: string = raw.name ?? ''
  const singer: string = raw.singer ?? ''
  const album: string = raw.album ?? ''
  const source: string = raw.source ?? ''
  const musicId: string = raw.musicId ?? raw.id ?? ''
  return {
    ...item,
    musicInfo: {
      id: musicId,
      lookupOnly: true,
      name,
      singer,
      album,
      albumName: album,
      source,
      songId: musicId,
      meta: {
        songId: musicId,
        albumName: album,
        picUrl: '',
        qualitys: [],
        _qualitys: {},
      },
    } as RecMusicInfo,
  }
}

const fillMusicInfoList = (list: RecPlayStatsItem[]): RecPlayStatsItem[] =>
  Array.isArray(list) ? list.map(fillMusicInfo) : []

// 推荐的开关和派生缓存只使用现有存储字段。
const ENABLED_KEY = 'personalDailyRec.enabled'
const DATA_KEYS = [
  'personalDailyRec.v2',
  'personalDailyRec.profile.v2',
  'personalDailyRec.history.v2',
] as const

export interface PersonalDailyScope {
  active: boolean
  cancelListeners: Set<() => void>
}

export interface SearchContext {
  deadline: number
  scope: PersonalDailyScope
  isCurrent: () => boolean
  onResponse?: () => void
}

let scope: PersonalDailyScope = { active: true, cancelListeners: new Set() }
let enabledCache: boolean | null = null
let enabledLoading: Promise<boolean> | null = null
let storageTail = Promise.resolve()
let privacyBarrier = storageTail
const enabledListeners = new Set<(enabled: boolean) => void>()
const invalidationListeners = new Set<() => void>()

const enqueueStorage = (write: () => Promise<void>): Promise<void> => {
  storageTail = storageTail.then(write).catch(() => {})
  return storageTail
}

const readEnabled = async (): Promise<boolean> => {
  if (enabledCache != null) return enabledCache
  if (enabledLoading) return enabledLoading
  const current = scope
  const loading = Promise.resolve()
    .then(() => getData<boolean>(ENABLED_KEY))
    .catch(() => null)
    .then((stored) => {
      if (scope === current && enabledCache == null) enabledCache = stored === true
      return enabledCache === true
    })
    .finally(() => {
      if (enabledLoading === loading) enabledLoading = null
    })
  enabledLoading = loading
  return loading
}

export const isPersonalDailyEnabled = (): Promise<boolean> => readEnabled()

export const getPersonalDailyEnabledCached = (): boolean | null => enabledCache

export const subscribePersonalDailyEnabled = (listener: (enabled: boolean) => void) => {
  enabledListeners.add(listener)
  return () => { enabledListeners.delete(listener) }
}

export const subscribePersonalDailyInvalidation = (listener: () => void) => {
  invalidationListeners.add(listener)
  return () => { invalidationListeners.delete(listener) }
}

const invalidateScope = () => {
  const previous = scope
  scope = { active: true, cancelListeners: new Set() }
  enabledLoading = null
  previous.active = false
  for (const listener of previous.cancelListeners) listener()
  for (const listener of invalidationListeners) listener()
}

const removeRecommendationData = async () => {
  for (const key of DATA_KEYS) {
    try {
      await removeData(key)
    } catch {
      // 单个清理失败不影响清理其余字段。
    }
  }
}

export const clearPersonalDailyData = (): Promise<void> => {
  const cleanup = enqueueStorage(removeRecommendationData)
  privacyBarrier = cleanup
  invalidateScope()
  return cleanup
}

export const setPersonalDailyEnabled = (enabled: boolean): Promise<void> => {
  const next = !!enabled
  const previous = enabledCache
  const write = enqueueStorage(async () => {
    try {
      await saveData(ENABLED_KEY, next)
    } catch {
      // 当前会话继续使用内存开关；清理不依赖于开关落盘成功。
    }
    if (!next) await removeRecommendationData()
  })
  if (!next) privacyBarrier = write
  enabledCache = next
  if (!next || previous !== next) invalidateScope()
  if (previous !== next) {
    for (const listener of enabledListeners) listener(next)
  }
  return write
}

export const capturePersonalDailyScope = async (): Promise<PersonalDailyScope | null> => {
  const current = scope
  if (!(await readEnabled())) return null
  // 关闭再开启时，先等旧缓存清理完成，不能重新读回旧数据。
  await privacyBarrier
  return current.active && enabledCache === true ? current : null
}

export const persistPersonalDailyResult = (
  isCurrent: () => boolean,
  entries: Array<[key: string, value: unknown]>
): Promise<void> =>
  enqueueStorage(async () => {
    for (const [key, value] of entries) {
      if (!isCurrent()) return
      try {
        await saveData(key, value)
      } catch {
        // 单个字段失败不阻塞当前会话。
      }
    }
  })

export const getEnabledPersonalDailyPlatforms = <T extends string>(platforms: readonly T[]): T[] =>
  platforms.filter((source) => isSearchPlatformEnabled(source))

export const PERSONAL_DAILY_SEARCH_CONCURRENCY = 6
export const PERSONAL_DAILY_SEARCH_TIMEOUT_MS = 8000

interface QueuedSearch {
  start: () => void
}

let activeCount = 0
const pending: QueuedSearch[] = []

const drain = () => {
  while (activeCount < PERSONAL_DAILY_SEARCH_CONCURRENCY && pending.length) {
    pending.shift()?.start()
  }
}

const scheduleSearch = (
  task: () => Promise<RecMusicInfo[] | null>,
  canStart: () => boolean,
  context: SearchContext
): Promise<RecMusicInfo[]> =>
  new Promise((resolve) => {
    let settled = false
    const { deadline, scope: currentScope } = context
    const finish = (value: RecMusicInfo[]) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      currentScope.cancelListeners.delete(cancel)
      const index = pending.indexOf(entry)
      if (index !== -1) pending.splice(index, 1)
      resolve(value)
    }
    const cancel = () => finish([])
    const eligible = () =>
      !settled && currentScope.active && context.isCurrent() && Date.now() < deadline && canStart()
    const entry: QueuedSearch = {
      start() {
        if (!eligible()) {
          cancel()
          return
        }
        activeCount++
        void task().then(
          (value) => {
            if (value == null || !eligible()) {
              cancel()
              return
            }
            context.onResponse?.()
            finish(value)
          },
          cancel
        ).finally(() => {
          // 真实 SDK 请求结束才释放位置，超时不是取消网络请求。
          activeCount--
          drain()
        })
      },
    }
    const timer = setTimeout(cancel, Math.max(0, deadline - Date.now()))
    if (!eligible()) {
      cancel()
      return
    }
    currentScope.cancelListeners.add(cancel)
    pending.push(entry)
    drain()
  })

/* ---------------------------------------------------------------------------
 * 【适配装配】异常一律吞掉转空值，避免阻塞首页。
 * ------------------------------------------------------------------------- */
export const deps: PersonalRecDeps = {
  getData: async <T = unknown>(key: string): Promise<T | null> => {
    try {
      return await getData<T>(key)
    } catch {
      return null
    }
  },
  saveData: async (key, value) => {
    try {
      await saveData(key, value)
    } catch {
      // 存储写入失败不影响本次会话
    }
  },
  getPlayHistory: async () => {
    try {
      return fillMusicInfoList(
        ((await getPlayHistory()) as unknown as RecHistoryItem[]) || []
      )
    } catch {
      return []
    }
  },
  getPlayStats: async () => {
    try {
      return fillMusicInfoList(
        ((await getPlayStats()) as unknown as RecPlayStatsItem[]) || []
      )
    } catch {
      return []
    }
  },
  loadPlayStats: async () => {
    try {
      return fillMusicInfoList(
        ((await loadPlayStats()) as unknown as RecPlayStatsItem[]) || []
      )
    } catch {
      return []
    }
  },
  getPlayStatsList: () => {
    try {
      return fillMusicInfoList(getPlayStatsList() as unknown as RecPlayStatsItem[])
    } catch {
      return []
    }
  },
  getLoveList: async () => {
    try {
      return ((await getListMusics(LIST_IDS.LOVE)) || []) as unknown as RecMusicInfo[]
    } catch {
      return []
    }
  },

  search: async (source, keyword, page, limit, context) => {
    try {
      const currentScope = context?.scope ?? await capturePersonalDailyScope()
      if (!currentScope || !currentScope.active || !isSearchPlatformEnabled(source)) return []
      return await scheduleSearch(
        async () => {
          const sdk = (musicSdk as any)[source]
          if (!sdk?.musicSearch?.search) return null
          const res = await sdk.musicSearch.search(keyword, page, limit, 0, { enableSerpApi: false })
          const list = res?.list ?? res
          return Array.isArray(list) ? normalizeSongs(list as RecMusicInfo[]) : null
        },
        () => enabledCache === true && isSearchPlatformEnabled(source),
        context ?? {
          scope: currentScope,
          isCurrent: () => currentScope.active,
          deadline: Date.now() + PERSONAL_DAILY_SEARCH_TIMEOUT_MS,
        }
      )
    } catch {
      return []
    }
  },
}
