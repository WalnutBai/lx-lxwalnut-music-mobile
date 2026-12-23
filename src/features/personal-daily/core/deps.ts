/**
 * ============================================================================
 * 依赖适配层 (Dependency Adapter)
 * ============================================================================
 * 这是整个推荐模块「唯一」与具体项目耦合的文件。
 *
 * 移植到另一个版本 / 另一个 App 时：
 *   1. 只需要修改本文件顶部 import，把它们指向新项目里等价的模块；
 *   2. 如果新项目的数据接口形状不同，只在下面的函数体里做一次字段转换；
 *   3. core/personalDailyRec.ts 与 ui/PersonalDailySection.tsx 无需改动。
 *
 * 本机必须能提供 5 类基础能力：
 *   - 本地键值存储 (getData / saveData / removeData)
 *   - 播放统计列表 (loadPlayStats / getPlayStatsList)
 *   - 播放历史 / 播放统计 (getPlayHistory / getPlayStats) —— 二选一即可，历史作为兜底
 *   - 本地「我的收藏」歌单 (getLoveList)
 *   - 在线搜索 (search)：酷狗 kg / 网易云 wy / QQ 音乐 tx / 酷我 kw 四平台
 *
 * 本版额外约束：
 *   - deps.search 内置并发闸门（≤6）、8s 硬超时、5 分钟 in-flight 去重，不叠加重试；
 *   - 隐私总开关 enabled 默认打开，关闭后不发任何搜索并清空本地推荐数据。
 * ============================================================================
 */

/* ---------------------------------------------------------------------------
 * 【移植适配】以下 import 已在本项目验证可直接用，保持 @/ 别名，不要改成相对路径。
 * ------------------------------------------------------------------------- */
import { getData, saveData, removeData } from '@/plugins/storage'
import { getPlayHistory, getPlayStats } from '@/utils/data'
import { getPlayStatsList, loadPlayStats } from '@/core/player/playStatsStore'
import { getListMusics } from '@/utils/listManage'
import { LIST_IDS } from '@/config/constant'
import musicSdk from '@/utils/musicSdk'
import { toNewMusicInfo } from '@/utils'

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
  meta?: { songId?: string; albumName?: string; picUrl?: string; [k: string]: any }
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
    limit: number
  ) => Promise<RecMusicInfo[]>
}

/* ---------------------------------------------------------------------------
 * 搜索结果规范化：必须转成 App 规范的 LX.Music.MusicInfoOnline。
 * 各平台 musicSearch 返回的是旧格式：kw 没有 id、tx 是裸数字 id 且缺 meta、
 * kg 的 id 缺 source 前缀；而播放列表写入 (listMusicOverwrite) 会丢弃无 id 的歌，
 * 详情点击定位又按 id 匹配下标，导致「30 首未全部入队」和「点 A 歌播 B 歌」。
 * ------------------------------------------------------------------------- */
const isCanonicalSong = (r: any): boolean => {
  const meta = r?.meta
  if (!r?.id || !meta || typeof meta !== 'object' || !meta.songId) return false
  if (r.source === 'kg') return r.id === `${meta.songId}_${meta.hash}` && !!meta.hash
  return r.id === `${r.source}_${meta.songId}`
}

export const normalizeRecSong = (raw: RecMusicInfo): RecMusicInfo | null => {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as any
  if (isCanonicalSong(r)) return r
  const converted = toNewMusicInfo(r) as RecMusicInfo | null
  if (converted?.id) return converted
  // 兜底：缺少 songmid 的异常结果，尽力补出规范 id / meta；实在不行就丢弃。
  const songId = r.meta?.songId ?? r.songId ?? r.songmid ?? r.mid ?? r.id ?? ''
  const source = r.source ?? ''
  if (!songId || !source) return null
  return {
    ...r,
    id: r.id || `${source}_${songId}`,
    meta: {
      songId,
      albumName: r.albumName ?? '',
      albumId: r.albumId ?? r.albumMid ?? '',
      picUrl: r.picUrl ?? r.img ?? null,
      qualitys: r.qualitys ?? r.types ?? [],
      _qualitys: r._qualitys ?? r._types ?? {},
      hash: r.hash ?? '',
    },
  } as RecMusicInfo
}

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

/* ---------------------------------------------------------------------------
 * 隐私开关：默认开启，首次读取落盘值；关闭后清空推荐数据且 deps.search 直接返回 []。
 * ------------------------------------------------------------------------- */
const ENABLED_KEY = 'personalDailyRec.enabled'
const DATA_KEYS = [
  'personalDailyRec.v2',
  'personalDailyRec.profile.v2',
  'personalDailyRec.history.v2',
] as const

let enabledCache: boolean | null = null
let enabledLoading: Promise<boolean> | null = null

const readEnabled = async (): Promise<boolean> => {
  if (enabledCache != null) return enabledCache
  if (enabledLoading) return enabledLoading
  enabledLoading = (async () => {
    try {
      const stored = await getData<boolean>(ENABLED_KEY)
      enabledCache = stored == null ? true : stored !== false
    } catch {
      enabledCache = true
    } finally {
      enabledLoading = null
    }
    return enabledCache as boolean
  })()
  return enabledLoading
}

export const isPersonalDailyEnabled = (): Promise<boolean> => readEnabled()

export const clearPersonalDailyData = async (): Promise<void> => {
  for (const key of DATA_KEYS) {
    try {
      await removeData(key)
    } catch {
      // 清理失败不应阻塞首页；下一次关闭/清理会再次尝试。
    }
  }
  enabledCache = null
  enabledLoading = null
  inFlight.clear()
}

export const setPersonalDailyEnabled = async (enabled: boolean): Promise<void> => {
  const next = !!enabled
  try {
    await saveData(ENABLED_KEY, next)
  } catch {
    // 落盘失败时仍以本次内存状态为准，避免误开推荐。
  }
  if (!next) await clearPersonalDailyData()
  enabledCache = next
}

/* ---------------------------------------------------------------------------
 * 搜索并发闸门：core 用 Promise.all 一次发 ~80 个搜索（四平台），SDK 真实请求并发限制到 6。
 * 注意：8s 超时只让调用方提前拿到 []，底层 SDK 未 settle 前不释放闸门名额。
 * deps 层不再叠加任何重试（SDK 自己有 retry）。
 * ------------------------------------------------------------------------- */
const MAX_CONCURRENT = 6
const REQUEST_TIMEOUT_MS = 8000
const DEDUPE_TTL_MS = 5 * 60 * 1000

let activeCount = 0
const waiters: Array<() => void> = []

const acquireSlot = (): Promise<void> =>
  new Promise((resolve) => {
    if (activeCount < MAX_CONCURRENT) {
      activeCount++
      resolve()
      return
    }
    waiters.push(() => {
      activeCount++
      resolve()
    })
  })

const releaseSlot = (): void => {
  activeCount--
  const next = waiters.shift()
  if (next) next()
}

const runLimited = <T>(task: () => Promise<T>, fallback: T): Promise<T> =>
  acquireSlot().then(
    () =>
      new Promise<T>((resolve) => {
        let released = false
        const releaseOnce = () => {
          if (released) return
          released = true
          releaseSlot()
        }
        Promise.resolve()
          .then(task)
          .then(
            (value) => {
              resolve(value)
              releaseOnce()
            },
            () => {
              resolve(fallback)
              releaseOnce()
            }
          )
      })
  )

// 超时从「发起调用」开始计时，排队时间也计入 8s；底层 SDK 未 settle 前不释放闸门名额。
const withTimeout = <T>(promise: Promise<T>, fallback: T): Promise<T> =>
  new Promise<T>((resolve) => {
    let done = false
    const finish = (value: T) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => finish(fallback), REQUEST_TIMEOUT_MS)
    promise.then(finish, () => finish(fallback))
  })

interface InFlightEntry {
  promise: Promise<RecMusicInfo[]>
  expiresAt: number
}

const inFlight = new Map<string, InFlightEntry>()

const pruneInFlight = (now: number): void => {
  for (const [key, entry] of inFlight) {
    if (entry.expiresAt <= now) inFlight.delete(key)
  }
}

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

  search: async (source, keyword, page, limit) => {
    try {
      if (!(await readEnabled())) return []
      const key = `${source}|${keyword}|${page}`
      const now = Date.now()
      pruneInFlight(now)
      const existing = inFlight.get(key)
      if (existing && existing.expiresAt > now) return existing.promise

      const task = async (): Promise<RecMusicInfo[]> => {
        if (!(await readEnabled())) return []
        const sdk = (musicSdk as any)[source]
        if (!sdk?.musicSearch?.search) return []
        const res = await sdk.musicSearch.search(keyword, page, limit)
        const list = res?.list ?? res
        return Array.isArray(list)
          ? (list as RecMusicInfo[]).map(normalizeRecSong).filter((s): s is RecMusicInfo => s != null)
          : []
      }

      const promise = withTimeout(
        runLimited(task, [] as RecMusicInfo[]),
        [] as RecMusicInfo[]
      )
      inFlight.set(key, { promise, expiresAt: Date.now() + DEDUPE_TTL_MS })
      promise.then(
        () => {
          const entry = inFlight.get(key)
          if (entry?.promise === promise) inFlight.delete(key)
        },
        () => {
          const entry = inFlight.get(key)
          if (entry?.promise === promise) inFlight.delete(key)
        }
      )
      return promise
    } catch {
      return []
    }
  },
}
