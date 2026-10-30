/**
 * 首页推荐流 · 数据层（2026-10-30，同步下游 `HomeFeedService.kt` / `HomeFeedContent.kt`）
 *
 * 这一层只做「取数 + 快照 + 固化」，不含任何 UI。逐块对应下游：
 *  - 第一排大卡 = 下游 `HomeFeedContent.kt:498-535`（每日推荐 30 首 + 平台补充卡）
 *  - 推荐歌单   = `HomeFeedService.kt:150-162`（歌单广场「最热/推荐」排序，随机抽 6 → UI 显示 5）
 *  - 推荐榜单   = `HomeFeedContent.kt:536-538` + `HomeFeedService.kt:345-350`（本地常量清单，零网络）
 *  - 新歌速递   = `HomeFeedService.kt:330-339`（wy/tx/kg 匿名新歌；kw/mg 用自家新歌榜前 8）
 *  - 主页推荐   = `HomeFeedService.kt:142-147`（tx 主页推荐流）
 *  - 歌曲推荐   = `HomeFeedService.kt:305`
 *  - 热门歌手 / 新专辑 / MV 精选 / 私人FM / 相似艺人 → 全部已实现（2026-10-30）：歌手区 wy/tx/kg 三家，
 *    kg 走匿名+安卓签名 `kg/homeFeed.js getTopArtists`（`kg/util.js:35` 的签名盐与下游同源）
 *
 * 刷新契约（1:1 下游，别改语义）：
 *  - 只有两个更新时机：进程冷启动后首次进页、用户手动刷新（下拉 / 长按平台胶囊）。`HomeFeedContent.kt:546-549`
 *  - 固化三层：进程内存 → 磁盘快照（无新鲜度门控，首帧兜底）→ 固化判定（30min + 跨天过期）。`HomeFeedService.kt:887/940-971`
 *  - 空结果绝不覆盖界面、绝不写固化层。`HomeFeedContent.kt:234-251`
 *  - 固化指纹用「登录身份」而不是 Cookie 串（票据会轮换）。`HomeFeedContent.kt:212-230`
 */
import musicSdk from '@/utils/musicSdk'
import settingState from '@/store/setting/state'
import { getData, saveData } from '@/plugins/storage'
import { getListDetail } from '@/core/leaderboard'
import type { ListInfoItem } from '@/store/songlist/state'
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import wyDailyRec from '@/utils/musicSdk/wy/dailyRec'
import kgDailyRec from '@/utils/musicSdk/kg/dailyRec'
import wyHomeFeed from '@/utils/musicSdk/wy/homeFeed'
import { fetchBoardCovers, type BoardSourceId } from './boardCovers'

export type FeedSource = 'tx' | 'wy' | 'kg' | 'kw' | 'mg'

export type OnlineSong = LX.Music.MusicInfoOnline

/** 平台标签与顺序，与下游 `HomeFeedContent.kt:88-94` 完全一致（企鹅/网易/酷狗/酷我/咪咕）。 */
export const FEED_SOURCES: { id: FeedSource; label: string }[] = [
  { id: 'tx', label: '企鹅' },
  { id: 'wy', label: '网易' },
  { id: 'kg', label: '酷狗' },
  { id: 'kw', label: '酷我' },
  { id: 'mg', label: '咪咕' },
]

/** 只有三家有「第一排大卡」，与下游 `HomeFeedContent.kt:1026-1031` 的 HOME_FEED_RICH_SOURCES 一致。 */
export const RICH_SOURCES: FeedSource[] = ['tx', 'wy', 'kg']

/**
 * 按设置过滤可见平台（下游 `HomeFeedContent.kt:144-149`：`unifiedSearchHiddenPlatforms` 过滤，
 * 且过滤后当前平台不可见要自动切到第一个可见平台 —— 切换那半在 `HomePage.tsx` 的 effect 里）。
 *
 * 键 `home.hiddenOnlinePlatforms`（`types/app_setting.d.ts`，@设置 2026-10-30 落）。
 * **全隐藏时回退成全部**：返回空数组等于把首页废掉，宁可无视这条设置也不让用户面对空白页。
 */
export const visibleFeedSources = (): { id: FeedSource; label: string }[] => {
  const hidden = (settingState.setting as any)?.['home.hiddenOnlinePlatforms']
  const hiddenSet = new Set<string>(Array.isArray(hidden) ? hidden.map(String) : [])
  const list = FEED_SOURCES.filter((s) => !hiddenSet.has(s.id))
  return list.length ? list : FEED_SOURCES
}

/** 横滑区展示上限：5，下游 `HomeFeedContent.kt:1024`。 */
export const ROW_LIMIT = 5

/** 下游「推荐榜单」= 该平台榜单清单前 5（`HomeFeedContent.kt:536-538`）。 */
export const BOARD_ROW_LIMIT = 5

/** 快照新鲜期：30 分钟，下游 `HomeFeedService.kt:887`。 */
export const FRESH_WINDOW_MS = 30 * 60 * 1000

/** 首页第一排大卡（下游 `HomeFeedContent.kt:987-996` 的 HomeFeatureCardData）。 */
export interface FeatureCard {
  /** 稳定 id：`<来源>:<标签>`，用于 FlatList key 与长按定位。 */
  id: string
  label: string
  songs: OnlineSong[]
  cover: string
  /**
   * 卡片定色（下游 `HomeFeatureCardData.background`）：**每卡一个色，不是主题色**。
   * 取值照下游原样抄：日推 `:508 0xFF2BB673`、平台补充卡 `:516 0xFF4A4E57`、
   * tx 猜你喜欢 `:525 0xFF5B8DEF` / 雷达 `:528 0xFF484C54` / 推荐新歌 `:531 0xFF3AA76D`。
   * 卡片底色与白圆钮里的图标 tint 都用它（下游 `:1401/:1490`）。
   */
  background: string
  /** 非空 = 这张卡代表一个平台歌单 → 点击进歌单详情；空 = 一批单曲。 */
  playlist?: ListInfoItem
}

/** 下游各卡定色（**原文数值**，不许自己调色）。 */
export const FEATURE_CARD_BG = {
  daily: '#2BB673',
  /** 平台补充卡（网易相似歌曲/歌单推荐/私人FM/相似艺人），下游 `:516` */
  supplement: '#4A4E57',
  txGuess: '#5B8DEF',
  txRadar: '#484C54',
  txNewSong: '#3AA76D',
} as const

export interface BoardCard {
  bangid: string
  name: string
  cover: string
}

/** 热门歌手单元（下游 `OnlineArtistItem`）。上游由 `musicSdk[source].homeFeed.getTopArtists` 提供。 */
export interface ArtistCard {
  /** 必须带 source：`ArtistDetail/index.tsx:46-49` 按 source 分支取句柄，tx 要用 `mid`、缺省会落到 `id` 跳错歌手。 */
  source: FeedSource
  id: string
  name: string
  cover: string
  /** 企鹅条目额外带 mid（`tx/homeFeed.js` 提供，tx 各处接口的通用句柄） */
  mid?: string
}

/** MV 精选单元（下游 `OnlineMvItem`，只有网易排这个区）。 */
export interface MvCard {
  source: FeedSource
  id: string
  name: string
  artist: string
  cover: string
}

/** 新专辑单元（网易，需登录）。 */
export interface AlbumCard {
  /** 同 ArtistCard：专辑详情也按 source 分流，缺省会取错句柄。 */
  source: FeedSource
  id: string
  name: string
  artist: string
  cover: string
}

export interface HomeFeedSnapshot {
  source: FeedSource
  /** 落盘时间（epoch ms）：跨天或超窗口即过期。 */
  savedAt: number
  featureCards: FeatureCard[]
  playlists: ListInfoItem[]
  boards: BoardCard[]
  newSongs: OnlineSong[]
  homeRecommendSongs: OnlineSong[]
  kugouRecommendSongs: OnlineSong[]
  artists: ArtistCard[]
  mvs: MvCard[]
  newAlbums: AlbumCard[]
}

export const emptyFeed = (source: FeedSource): HomeFeedSnapshot => ({
  source,
  savedAt: 0,
  featureCards: [],
  playlists: [],
  boards: [],
  newSongs: [],
  homeRecommendSongs: [],
  kugouRecommendSongs: [],
  artists: [],
  mvs: [],
  newAlbums: [],
})

/** 任一分区有内容（下游 `HomeFeedService.kt:854-860`）。 */
export const hasContent = (f: HomeFeedSnapshot): boolean =>
  f.featureCards.length > 0 ||
  f.playlists.length > 0 ||
  f.boards.length > 0 ||
  f.newSongs.length > 0 ||
  f.homeRecommendSongs.length > 0 ||
  f.kugouRecommendSongs.length > 0 ||
  f.artists.length > 0 ||
  f.mvs.length > 0 ||
  f.newAlbums.length > 0

const sameLocalDay = (a: number, b: number): boolean => {
  const da = new Date(a)
  const db = new Date(b)
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  )
}

/** 快照是否仍在新鲜期内：跨天必过期；同一天超过 30 分钟也过期（下游 `HomeFeedService.kt:966-971`）。 */
export const isFresh = (f: HomeFeedSnapshot): boolean => {
  if (!f.savedAt) return false
  const now = Date.now()
  if (!sameLocalDay(f.savedAt, now)) return false
  return now - f.savedAt < FRESH_WINDOW_MS
}

// ── 固化层 ─────────────────────────────────────────────────────────────
// 进程内存：切页返回 / 切平台都不重拉（下游 HomeFeedRuntime，`HomeFeedService.kt:1328-1420`）
const memory = new Map<FeedSource, HomeFeedSnapshot>()
const loadedMark = new Map<FeedSource, string>()

/** 登录身份指纹：只用「有没有 CK + CK 前 8 位」做粗指纹，避免票据轮换导致误判（下游用 loginIdentityFingerprint）。 */
const loginMarkOf = (source: FeedSource): string => {
  const cookie = (settingState.setting as any)[`common.${source}_cookie`] || ''
  return cookie ? `${cookie.length}:${cookie.slice(0, 8)}` : ''
}

export const cachedFeed = (source: FeedSource): HomeFeedSnapshot | undefined => memory.get(source)
export const isLoaded = (source: FeedSource): boolean => loadedMark.has(source)
export const loadedMarkOf = (source: FeedSource): string => loadedMark.get(source) ?? ''
export const currentLoginMark = (source: FeedSource): string => loginMarkOf(source)

export const markLoaded = (source: FeedSource, feed: HomeFeedSnapshot): void => {
  memory.set(source, feed)
  loadedMark.set(source, loginMarkOf(source))
}

/** 作废某平台（或全部）固化：长按平台胶囊 = 手动刷新该平台（下游 `HomeFeedContent.kt:601-609`）。 */
export const invalidate = (source?: FeedSource): void => {
  if (source) {
    memory.delete(source)
    loadedMark.delete(source)
  } else {
    memory.clear()
    loadedMark.clear()
  }
}

// ── 磁盘快照 ───────────────────────────────────────────────────────────
const KEY_PREFIX = 'v4__home_feed__'
/** 结构版本：加/改分区必须 +1（下游 `HomeFeedService.kt:898-915` 的 SNAPSHOT_VERSION=10）。 */
const SNAPSHOT_VERSION = 1

type StoredSnapshot = HomeFeedSnapshot & { v: number }

const readDisk = async (source: FeedSource): Promise<HomeFeedSnapshot | null> => {
  try {
    const raw = await getData<StoredSnapshot>(KEY_PREFIX + source)
    if (!raw || raw.v !== SNAPSHOT_VERSION) return null
    const feed: HomeFeedSnapshot = { ...emptyFeed(source), ...raw, source }
    return hasContent(feed) ? feed : null
  } catch {
    return null
  }
}

/**
 * 首帧用：**不看新鲜度**（旧快照照旧先渲染，不闪空白/骨架）——下游 `HomeFeedSnapshotStore.load`。
 * 组合期不调用它，只能在 IO 侧 await（下游 `HomeFeedContent.kt:152-210` 那条「组合期禁止同步读盘」）。
 */
export const loadForFirstFrame = async (source: FeedSource): Promise<HomeFeedSnapshot | null> => {
  const mem = memory.get(source)
  if (mem) return mem
  return readDisk(source)
}

/** 固化判定用：过期/跨天返回 null → 进首页自动重拉一次（下游 `loadFull`）。 */
export const loadForGuard = async (source: FeedSource): Promise<HomeFeedSnapshot | null> => {
  const feed = await readDisk(source)
  if (!feed || !isFresh(feed)) return null
  return feed
}

export const saveFeed = (feed: HomeFeedSnapshot): void => {
  markLoaded(feed.source, feed)
  void saveData(KEY_PREFIX + feed.source, { ...feed, v: SNAPSHOT_VERSION }).catch(
    () => {}
  )
}

export const clearFeed = (): void => {
  invalidate()
  for (const { id } of FEED_SOURCES) void saveData(KEY_PREFIX + id, null).catch(() => {})
}

// ── 取数小工具 ─────────────────────────────────────────────────────────
const shuffle = <T,>(arr: T[]): T[] => {
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const uniqByKey = <T,>(arr: T[], key: (v: T) => string): T[] => {
  const seen = new Set<string>()
  return arr.filter((item) => {
    const k = key(item)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

const songKey = (m: OnlineSong): string => `${m.source}__${m.meta?.songId ?? m.id}`

/**
 * 跨层守卫（队长 2026-10-30 升级为全组规矩）：**`as OnlineSong[]` 不是校验，只是让编译器闭嘴。**
 *
 * 起因：`wyDailyRec.getSimilarSongs` 在 `wy/dailyRec.js:217` 直接 `return body.songs`（weapi 原始对象，
 * 没有 `meta`、没有 `source`），我在装配层写了 `as OnlineSong[]` 一路放行 —— 结果封面全空、播放链路也拿不到
 * `meta.songId`，而编译期一句抱怨都没有。
 *
 * 所以装配层必须在**运行时**验一个必需字段：歌曲看 `meta.songId`。**只 warn、不改数据** ——
 * 这道守卫留在这里不是为了这一次，而是下次有人再接一个「裸返回」的接口时当场暴露，不用等用户看见没图。
 */
const guardSongs = <T extends OnlineSong>(label: string, list: T[]): T[] => {
  if (!list.length) return list
  let missing = 0
  for (const s of list) if (!s?.meta?.songId) missing++
  if (missing) {
    console.warn(
      `[homeFeed] ${label} 返回非标准形状（${missing}/${list.length} 首缺 meta.songId）→ 封面与播放都会失效`
    )
  }
  return list
}

/**
 * 卡片封面：**不能只看首曲**。
 *
 * 2026-10-30 修：原来到处写 `list[0]?.meta?.picUrl ?? ''`，只要首曲没有封面，
 * 整张卡就退成纯色块 —— 用户报的「相似歌曲（网易第二张）不显示背景」就是这个形状，
 * 而不是渲染问题。这里改成「列表里第一张非空封面」，多扫几次字符串、不额外发请求。
 */
const firstCover = (list: OnlineSong[]): string => {
  for (const s of list) {
    const url = s.meta?.picUrl
    if (url) return url
  }
  return ''
}

/**
 * 每块独立 runCatching：任一块失败只让该块为空，整页仍然出内容（下游 `HomeFeedService.kt:98-324`
 * 的十几路 `async { runCatching{} }` 同一策略）。
 */
const settle = async <T,>(label: string, task: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await task()
  } catch (e: any) {
    console.warn(`[homeFeed] ${label} 失败: ${e?.message ?? e}`)
    return fallback
  }
}

/**
 * **空结果不是异常**：`settle` 只接抛错，接口「成功返回空 list」它抓不到 —— 界面表现是整块消失、
 * 日志里干干净净，用户报「咪咕没有新歌速递」时就无法定责（是接口空、是 id 错、还是根本没走到）。
 * 所以凡是「该出却没出」的区块显式打一条带 label 的 warn，让缺失可观测。
 */
const warnIfEmpty = <T,>(label: string, list: T[], hint: string): T[] => {
  if (!list.length) console.warn(`[homeFeed] ${label} 为空（${hint}）→ 界面该区块不会出现`)
  return list
}

/** 各平台歌单广场的排序候选 id（下游 `HomeFeedService.kt:150-162` 是先问 sorts 再挑最热/推荐）。 */
const PLAZA_SORT_CANDIDATES: Record<FeedSource, string[]> = {
  tx: ['5', 'hot', ''],
  wy: ['hot', '5', ''],
  kg: ['5', 'hot', ''],
  kw: ['5', 'hot', ''],
  mg: ['5', 'hot', ''],
}

/**
 * 「推荐歌单」：歌单广场候选 + （企鹅）官方/编辑精选歌单合并去重。
 *
 * 下游 `HomeFeedService.kt:163-170` 把 `get_recommend_feed` 里 type=500 的歌单**并进本区**，
 * @源流 2026-10-30 交付 `tx.homeFeed.getRecommendPlaylists`（返回 `{source,id,name,coverUrl,dirId?}`）。
 *
 * **`cnt` 实测恒为 0，绝不写进 `total`**：写进去界面就会显示「0 首」，比不显示更糟。
 */
const fetchPlazaPlaylists = async (source: FeedSource): Promise<ListInfoItem[]> => {
  const songList: any = (musicSdk as any)[source]?.songList
  let plaza: ListInfoItem[] = []
  if (songList?.getList) {
    for (const sortId of PLAZA_SORT_CANDIDATES[source]) {
      const list = await settle(
        `plaza ${source} sort=${sortId || 'default'}`,
        async () => {
          const res = await songList.getList(sortId, '', 1)
          return (Array.isArray(res) ? res : res?.list ?? []) as ListInfoItem[]
        },
        [] as ListInfoItem[]
      )
      if (list.length) {
        plaza = shuffle(list).slice(0, ROW_LIMIT)
        break
      }
    }
  }
  if (source !== 'tx') return plaza

  const rec = await settle(
    'tx recommendPlaylists',
    async () => {
      const mod: any = (musicSdk as any).tx?.homeFeed
      if (!mod?.getRecommendPlaylists) return [] as any[]
      return ((await mod.getRecommendPlaylists(6))?.list ?? []) as any[]
    },
    [] as any[]
  )
  if (!rec.length) return plaza

  // 按 id 去重（下游同一处也是 merge + distinct；`source__id` 与歌单详情的句柄同构）
  const seen = new Set(plaza.map((p) => `${p.source ?? source}__${p.id}`))
  for (const p of rec) {
    const id = String(p?.id ?? '')
    const name = String(p?.name ?? '')
    if (!id || !name) continue
    const key = `tx__${id}`
    if (seen.has(key)) continue
    seen.add(key)
    plaza.push({
      id,
      name,
      img: String(p?.coverUrl ?? ''),
      author: '',
      source: 'tx',
    })
  }
  return plaza
}

/** 「推荐榜单」：该平台榜单清单前 5 + 封面（与榜单页同一数据源，下游 `HomeFeedService.kt:345-356`）。 */
const fetchBoards = async (source: FeedSource): Promise<BoardCard[]> => {
  const [boards, covers] = await Promise.all([
    settle(
      `boards ${source}`,
      async () => ((await (musicSdk as any)[source].leaderboard.getBoards())?.list ?? []) as any[],
      [] as any[]
    ),
    settle(`boardCovers ${source}`, () => fetchBoardCovers(source as BoardSourceId), new Map()),
  ])
  return boards.slice(0, BOARD_ROW_LIMIT).map((b) => ({
    bangid: String(b.bangid ?? b.id ?? ''),
    name: String(b.name ?? ''),
    cover: (covers as Map<string, string>).get(String(b.bangid ?? b.id ?? '')) ?? '',
  }))
  /*
    封面兜底（2026-10-30 用户报「酷狗推荐榜不显示背景」）：
    榜单清单与「榜单封面接口」的 id 集合**并不一致** —— 实测酷狗 rank/list 返回 56 条，
    里面没有 `59703`（蜂鸟流行音乐榜，`kg/leaderboard.js:7`），所以那张卡永远拿不到封面。

    这里对缺封面的榜最多补 3 张：取该榜第 1 首的封面顶上。上限 3 是为了不让「封面接口整体失败」
    变成 5 个额外串行请求拖慢首屏。补不出来就维持纯色块（D-6，不编造图片）。
  */
  const out = boards.slice(0, BOARD_ROW_LIMIT).map((b) => ({
    bangid: String(b.bangid ?? b.id ?? ''),
    name: String(b.name ?? ''),
    cover: (covers as Map<string, string>).get(String(b.bangid ?? b.id ?? '')) ?? '',
  }))
  /*
    **并行**，不是 for + await：`fetchBoards` 在 `fetchFeed` 的 `Promise.all` 里，串行 3 次
    就是首屏多等 3 个往返（队长 2026-10-30 指出）。上限 3 只限最坏次数，不限延迟形状。
    仍然只补缺封面的榜、最多 3 张；补不出保持纯色块（D-6，不编造图片）。
  */
  const missing = out.filter((b) => !b.cover).slice(0, 3)
  if (missing.length) {
    const urls = await Promise.all(
      missing.map((b) =>
        settle(
          `boardCoverFallback ${source}:${b.bangid}`,
          async () =>
            firstCover(((await getListDetail(`${source}__${b.bangid}`, 1)).list ?? []) as OnlineSong[]),
          ''
        )
      )
    )
    missing.forEach((b, i) => {
      if (urls[i]) b.cover = urls[i]
    })
  }
  return out
}
/** kw / mg 没有匿名新歌接口 → 用自家「新歌榜」前 8（下游 `HomeFeedService.kt:85-86`、`:330-339`）。 */
const NEW_SONG_BOARD_ID: Partial<Record<FeedSource, string>> = { kw: '17', mg: '27553319' }
const fetchNewSongs = async (source: FeedSource): Promise<OnlineSong[]> => {
  if (source === 'kg') {
    return warnIfEmpty(
      'kg newSongs',
      await settle(
        'kg newSongs',
        async () => (await kgDailyRec.getNewSongs()).list ?? [],
        [] as OnlineSong[]
      ),
      'kgDailyRec.getNewSongs 返回空'
    )
  }
  if (source === 'kw' || source === 'mg') {
    const boardId = NEW_SONG_BOARD_ID[source]
    if (!boardId) {
      console.warn(`[homeFeed] newSongBoard ${source} 无榜 id → 「新歌速递」不会出现`)
      return []
    }
    return warnIfEmpty(
      `newSongBoard ${source}`,
      await settle(
        `newSongBoard ${source}`,
        async () => ((await getListDetail(`${source}__${boardId}`, 1)).list ?? []).slice(0, 8),
        [] as OnlineSong[]
      ),
      `boardId=${boardId}，getListDetail 返回空或抛错（抛错时上面已有一条「失败」）`
    )
  }
  if (source === 'wy') {
    // 2026-10-30 @源流 新补：`wy/homeFeed.js:55 getNewSongs`（匿名 `/api/personalized/newsong`，实测 200）
    return warnIfEmpty(
      'wy newSongs',
      await settle(
        'wy newSongs',
        async () => ((await wyHomeFeed.getNewSongs(8))?.list ?? []) as OnlineSong[],
        [] as OnlineSong[]
      ),
      'wy/homeFeed.js getNewSongs 返回空'
    )
  }
  // tx 的「推荐新歌」并入第一排卡（下游 `HomeFeedContent.kt:717-718` 只有非 tx 才出「新歌速递」区）
  return []
}

/**
 * 第一排大卡。逐条对齐下游 `HomeFeedService.kt`：
 *  - 每日推荐 30 首（`:189-226`，需登录；未登录/失败则整张卡不出现）
 *  - tx：猜你喜欢 `:136-141`、雷达推荐 `:130-135`、推荐新歌（`getRecommendNewsong`）
 *  - wy：相似歌曲 / 歌单推荐 / 私人FM / 相似艺人（`:227-297`）→ **待 @源流 补齐 artist/top、fm、相似艺人接口**
 *  - kg：猜你喜欢/专属好歌/风格推荐/相似推荐（`:180-185`）→ **待 @源流**
 */
const fetchFeatureCards = async (source: FeedSource): Promise<FeatureCard[]> => {
  const cookie = (settingState.setting as any)[`common.${source}_cookie`] || ''
  const cards: FeatureCard[] = []

  if (source === 'tx') {
    const [daily, guess, radar, newSong] = await Promise.all([
      settle('tx 每日推荐 30 首', async () => (await txDailyRec.getDaily30Songs()).list ?? [], [] as OnlineSong[]),
      settle('tx 猜你喜欢', async () => (await txDailyRec.getGuessRecommend()).list ?? [], [] as OnlineSong[]),
      settle('tx 雷达推荐', async () => (await txDailyRec.getRadarRecommend(1)).list ?? [], [] as OnlineSong[]),
      settle('tx 推荐新歌', async () => (await txDailyRec.getRecommendNewsong()).list ?? [], [] as OnlineSong[]),
    ])
    const push = (label: string, songs: OnlineSong[], background: string) => {
      const list = uniqByKey(songs, songKey)
      if (!list.length) return
      const cover = firstCover(list)
      // 「卡片没有背景」从此可观测：空封面 = 纯色块，和「图片加载失败」是两回事，别混。
      if (!cover) console.warn(`[homeFeed] tx 卡片「${label}」整列都没有封面 → 界面显示纯色块`)
      cards.push({
        id: `${source}:${label}`,
        label,
        songs: list,
        cover,
        background,
      })
    }
    push('每日推荐 30 首', daily, FEATURE_CARD_BG.daily)
    push('猜你喜欢', guess, FEATURE_CARD_BG.txGuess)
    push('雷达推荐', radar, FEATURE_CARD_BG.txRadar)
    push('推荐新歌', newSong, FEATURE_CARD_BG.txNewSong)
    return cookie ? cards : cards.filter((c) => c.label !== '每日推荐 30 首')
  }

  if (source === 'wy') {
    const daily = await settle(
      'wy 每日推荐',
      async () => (await wyDailyRec.getList(cookie))?.list ?? [],
      [] as OnlineSong[]
    )
    const list = uniqByKey(daily, songKey)
    if (cookie && list.length)
      cards.push({
        id: `${source}:每日推荐 30 首`,
        label: '每日推荐 30 首',
        songs: list,
        cover: firstCover(list),
        background: FEATURE_CARD_BG.daily,
      })
    return cards
  }

  if (source === 'kg') {
    const daily = await settle(
      'kg 每日推荐',
      async () => (await kgDailyRec.getEverydayRecommend())?.list ?? [],
      [] as OnlineSong[]
    )
    const list = uniqByKey(daily, songKey)
    if (list.length)
      cards.push({
        id: `${source}:每日推荐 30 首`,
        label: '每日推荐 30 首',
        songs: list,
        cover: firstCover(list),
        background: FEATURE_CARD_BG.daily,
      })
    /*
      酷狗四张补充卡（下游 `HomeFeedService.kt:580-627`）：猜你喜欢 / 专属好歌 / 风格推荐 / 相似推荐。
      @源流 2026-10-30 交付，返回 `{label, songs, coverUrl}`，**没有 id** → 这里补 `kg:<label>` 对齐
      `FeatureCard` 的形状（key 必须是稳定字符串，否则横滑行 key 抖动）。

      种子取日推首曲的 `meta.songId`：`kg/dailyRec.js:17/41` 就是把 `audio_id` 塞进 `songId` 的，
      与下游用 `album_audio_id` 作种子同形。**拿不到种子时不传，「相似推荐」自己不出卡** ——
      下游同口径，不许为了凑满四张去构造假种子。
    */
    const seedAudioId = list[0]?.meta?.songId ? String(list[0].meta.songId) : ''
    const extra = await settle(
      'kg recommendCards',
      async () => {
        const mod: any = (musicSdk as any).kg?.homeFeed
        if (!mod?.getRecommendCards) return [] as any[]
        return (await mod.getRecommendCards(seedAudioId)) as any[]
      },
      [] as any[]
    )
    for (const c of extra) {
      const songs = uniqByKey((c?.songs ?? []) as OnlineSong[], songKey)
      if (!songs.length) continue
      const label = String(c?.label ?? '')
      if (!label) continue
      cards.push({
        id: `kg:${label}`,
        label,
        songs,
        cover: String(c?.coverUrl ?? firstCover(songs)),
        // 酷狗这几张属「平台补充卡」，下游对非企鹅补充卡统一用 `:516` 的灰（不是我们调色）
        background: FEATURE_CARD_BG.supplement,
      })
    }
    return cards
  }

  // kw / mg：下游同样没有第一排（HOME_FEED_RICH_SOURCES 不含这两家）
  return []
}

// ── 对外唯一入口 ───────────────────────────────────────────────────────
/** 热门歌手：wy / tx / kg 均已交付（`wy/homeFeed.js` getTopArtists、`tx/homeFeed.js` getTopArtists、`kg/homeFeed.js` getTopArtists，2026-10-30）；kw/mg 无此能力 → 隐藏。 */
const fetchArtists = async (source: FeedSource): Promise<ArtistCard[]> => {
  const mod: any = (musicSdk as any)[source]?.homeFeed
  if (!mod?.getTopArtists) return []
  return settle(
    `artists ${source}`,
    async () => {
      const res = await mod.getTopArtists(24, 0)
      return ((res?.list ?? []) as any[]).map((a) => ({
        source,
        id: String(a.id ?? a.artistId ?? ''),
        name: String(a.name ?? ''),
        cover: String(a.coverUrl ?? a.cover ?? a.avatar ?? a.img1v1Url ?? ''),
        mid: a.mid == null ? undefined : String(a.mid),
      }))
    },
    [] as ArtistCard[]
  )
}

/** MV 精选：只有网易排这个区（下游 `HomeFeedService.kt:110-115`），封面 16:9。 */
const fetchMvs = async (source: FeedSource): Promise<MvCard[]> => {
  if (source !== 'wy') return []
  return settle(
    'wy mvFirst',
    async () => {
      const res = await wyHomeFeed.getMvFirst(8)
      return ((res?.list ?? []) as any[]).map((m) => ({
        source: 'wy' as FeedSource,
        id: String(m.id ?? m.mvId ?? ''),
        name: String(m.name ?? ''),
        artist: String(m.artist ?? m.artistName ?? ''),
        cover: String(m.coverUrl ?? m.cover ?? ''),
      }))
    },
    [] as MvCard[]
  )
}

/** 新专辑：网易且需登录（下游 `HomeFeedService.kt:298-304`；上游同源 `/album/new`）。 */
const fetchNewAlbums = async (source: FeedSource, cookie: string): Promise<AlbumCard[]> => {
  if (source !== 'wy' || !cookie) return []
  return settle(
    'wy newAlbums',
    async () => {
      const res = await wyHomeFeed.getNewAlbums(8, 0)
      return ((res?.list ?? []) as any[]).slice(0, 8).map((a) => ({
        source: 'wy' as FeedSource,
        id: String(a.id ?? a.albumId ?? ''),
        name: String(a.name ?? ''),
        artist: String(a.artist ?? a.artistName ?? ''),
        cover: String(a.coverUrl ?? a.cover ?? ''),
      }))
    },
    [] as AlbumCard[]
  )
}

/**
 * 网易四张补充卡（下游 `HomeFeedService.kt:227-297`）：相似歌曲 / 歌单推荐 / 私人FM / 相似艺人。
 * 种子分别是「日推第一首」与「热门歌手第一位」，两个种子都拿不到时不生成对应卡（不造假数据）。
 * 全部需要登录 Cookie，未登录直接返回空（下游同样「未登录该区自然消失」）。
 */
const fetchNeteaseExtraCards = async (
  cookie: string,
  dailySongs: OnlineSong[],
  artists: ArtistCard[]
): Promise<FeatureCard[]> => {
  if (!cookie) return []
  const wy: any = musicSdk.wy
  const seedSongId = dailySongs[0]?.meta?.songId ?? ''
  const seedArtistId = artists[0]?.id ?? ''
  const cards: FeatureCard[] = []

  const [similarSongs, recPlaylists, personalFm, similarArtist] = await Promise.all([
    seedSongId
      ? settle(
          'wy 相似歌曲',
          async () => {
            const r: any = await wyDailyRec.getSimilarSongs(seedSongId, 30)
            return (Array.isArray(r) ? r : r?.list ?? []) as OnlineSong[]
          },
          [] as OnlineSong[]
        )
      : Promise.resolve([] as OnlineSong[]),
    settle(
      'wy 推荐歌单',
      async () => {
        const r: any = await wyDailyRec.getRecPlaylists(cookie)
        return (Array.isArray(r) ? r : r?.list ?? []) as ListInfoItem[]
      },
      [] as ListInfoItem[]
    ),
    settle(
      'wy 私人FM',
      async () => {
        const res: any = await wy.extended.getPersonalFm()
        return (Array.isArray(res) ? res : res?.list ?? []) as OnlineSong[]
      },
      [] as OnlineSong[]
    ),
    seedArtistId
      ? settle(
          'wy 相似艺人',
          async () => {
            const sims: any[] = (await wy.artist.getSimilar(seedArtistId)) ?? []
            const first = sims[0]
            if (!first) return [] as OnlineSong[]
            const res: any = await wy.artist.getSongs(first.id ?? first.artistId, 'hot', 30, 0)
            return (res?.list ?? []) as OnlineSong[]
          },
          [] as OnlineSong[]
        )
      : Promise.resolve([] as OnlineSong[]),
  ])

  const push = (
    label: string,
    songs: OnlineSong[],
    cover?: string,
    playlist?: ListInfoItem
  ) => {
    // 守卫放在 push 里：wy 四张补充卡（相似歌曲 / 歌单推荐 / 私人FM / 相似艺人）全部经过这里，
    // 以后再加卡也自动被覆盖，不需要每个调用点各写一遍。
    const list = uniqByKey(guardSongs(`wy ${label}`, songs), songKey)
    if (!list.length) return
    const resolved = cover || firstCover(list)
    if (!resolved) console.warn(`[homeFeed] wy 卡片「${label}」整列都没有封面 → 界面显示纯色块`)
    cards.push({
      id: `wy:${label}`,
      label,
      songs: list,
      cover: resolved,
      // 补充卡统一下游 `:516` 的灰（不是主题色）
      background: FEATURE_CARD_BG.supplement,
      playlist,
    })
  }

  push('相似歌曲', similarSongs)
  // 「歌单推荐」是**歌单身份卡**：点击进歌单详情而不是直接播放（下游 `:242-263`）
  const firstPlaylist = (recPlaylists as ListInfoItem[])[0]
  if (firstPlaylist) {
    const songs = await settle(
      'wy 推荐歌单歌曲',
      async () => ((await (wy.songList.getListDetail(firstPlaylist.id, 1))?.list ?? []) as OnlineSong[]).slice(0, 10),
      [] as OnlineSong[]
    )
    push('歌单推荐', songs, firstPlaylist.img, firstPlaylist)
  }
  push('私人FM', personalFm)
  push('相似艺人', similarArtist)
  return cards
}

/**
 * 拉一个平台的全部首页内容。**内部每块都 runCatching**，所以「全平台失败」时会返回一份空 data ——
 * 调用方必须用 [hasContent] 拦住它，绝不覆盖界面、绝不写固化层（下游 `HomeFeedContent.kt:234-251` 的教训）。
 */
export const fetchFeed = async (source: FeedSource): Promise<HomeFeedSnapshot> => {
  const feed = emptyFeed(source)
  const cookie = (settingState.setting as any)[`common.${source}_cookie`] || ''
  const [featureCards, playlists, boards, newSongs, homeRecommendSongs, kugouRecommendSongs, artists, mvs, newAlbums] =
    await Promise.all([
      fetchFeatureCards(source),
      fetchPlazaPlaylists(source),
      fetchBoards(source),
      fetchNewSongs(source),
      source === 'tx'
        ? settle(
            'tx 主页推荐',
            async () => (await txDailyRec.getHomeRecommendSongs()).list ?? [],
            [] as OnlineSong[]
          )
        : Promise.resolve([] as OnlineSong[]),
      source === 'kg'
        ? settle(
            'kg 歌曲推荐',
            async () => (await kgDailyRec.getRecommendSongs())?.list ?? [],
            [] as OnlineSong[]
          )
        : Promise.resolve([] as OnlineSong[]),
      fetchArtists(source),
      fetchMvs(source),
      fetchNewAlbums(source, cookie),
    ])

  // 网易四张补充卡依赖「日推首曲」与「热门歌手第一位」两个种子 → 必须在上面两块之后
  const extraCards =
    source === 'wy'
      ? await fetchNeteaseExtraCards(
          cookie,
          featureCards.find((c) => c.label === '每日推荐 30 首')?.songs ?? [],
          artists
        )
      : []

  feed.featureCards = [...featureCards, ...extraCards]
  feed.playlists = playlists
  feed.boards = boards
  feed.newSongs = uniqByKey(newSongs, songKey)
  feed.homeRecommendSongs = uniqByKey(homeRecommendSongs, songKey)
  feed.kugouRecommendSongs = uniqByKey(kugouRecommendSongs, songKey)
  feed.artists = artists
  feed.mvs = mvs
  feed.newAlbums = newAlbums
  feed.savedAt = Date.now()
  return feed
}
