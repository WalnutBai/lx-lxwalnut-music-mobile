import musicSdk from '@/utils/musicSdk'
import { normalizeOnlineMusicInfo } from '@/utils'
import settingState from '@/store/setting/state'
import { isOnlinePlatformVisible } from '@/core/onlineVisibility'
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

const FEED_SOURCES: { id: FeedSource; label: string }[] = [
  { id: 'tx', label: '企鹅' },
  { id: 'wy', label: '网易' },
  { id: 'kg', label: '酷狗' },
  { id: 'kw', label: '酷我' },
  { id: 'mg', label: '咪咕' },
]

export const RICH_SOURCES: FeedSource[] = ['tx', 'wy', 'kg']

export const visibleFeedSources = (): { id: FeedSource; label: string }[] => {
  const list = FEED_SOURCES.filter((item) => isOnlinePlatformVisible(item.id, 'home'))
  return list.length ? list : FEED_SOURCES
}

const ROW_LIMIT = 5

export const BOARD_ROW_LIMIT = 5

/*
  快照复用口径（2026-11-03 按用户验收口径改写）：
  **只看「是不是今天」**。

  之前这里还叠了一个 30 分钟窗口，配合「冷启动必拉」的守卫，效果是用户重启一次
  （隔了半小时以上）整页就重拉一遍 —— 用户读作「第二次打开又变回空白」。
  现在的口径：
    · 第二次进入软件 → 立刻铺上次落盘的内容（`loadForFirstFrame` 不看新鲜度）；
    · 当天之内 → 一个接口都不打（样式 B）；
    · 跨天 / 手动下拉 / 长按平台胶囊 → 重新拉，拉到后覆盖上去（样式 C）。
*/

export interface FeatureCard {
  id: string
  label: string
  songs: OnlineSong[]
  cover: string
  background: string
  playlist?: ListInfoItem
  stream?: 'guess' | 'radar'
}

const FEATURE_CARD_BG = {
  daily: '#2BB673',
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

export interface ArtistCard {
  source: FeedSource
  id: string
  name: string
  cover: string
  mid?: string
}

export interface MvCard {
  source: FeedSource
  id: string
  name: string
  artist: string
  cover: string
}

export interface AlbumCard {
  source: FeedSource
  id: string
  name: string
  artist: string
  cover: string
}

export interface HomeFeedSnapshot {
  source: FeedSource
  savedAt: number
  loginMark?: string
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

/** 快照是否还「算今天的」：同一天即可复用，跨天必过期（见上方口径说明）。 */
const isFresh = (f: HomeFeedSnapshot): boolean => {
  if (!f.savedAt) return false
  return sameLocalDay(f.savedAt, Date.now())
}

const memory = new Map<FeedSource, HomeFeedSnapshot>()
const loadedMark = new Map<FeedSource, string>()
const mustRefetch = new Set<FeedSource>()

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

export const canReuseSnapshot = (source: FeedSource, feed: HomeFeedSnapshot): boolean =>
  !mustRefetch.has(source) && isFresh(feed) && (feed.loginMark ?? '') === loginMarkOf(source)

/**
 * 只写进进程内存，**不标记「已固化」**。
 * 冷启动/切平台读到的磁盘快照要先垫进内存：① 切换回来不用再读盘；
 * ② 过期后重新拉取时，`saveFeed` 的增量合并要拿它当底（见 `mergeFeed`）。
 */
export const cacheSnapshot = (feed: HomeFeedSnapshot): void => {
  memory.set(feed.source, feed)
}

export const invalidate = (source?: FeedSource): void => {
  if (source) {
    memory.delete(source)
    loadedMark.delete(source)
    mustRefetch.add(source)
  } else {
    memory.clear()
    loadedMark.clear()
    for (const { id } of FEED_SOURCES) mustRefetch.add(id)
  }
}

const KEY_PREFIX = 'v4__home_feed__'
const SNAPSHOT_VERSION = 3

type StoredSnapshot = HomeFeedSnapshot & { v: number }

const readDisk = async (source: FeedSource): Promise<HomeFeedSnapshot | null> => {
  try {
    const raw = await getData<StoredSnapshot>(KEY_PREFIX + source)
    if (!raw) return null
    /*
      版本不符**不再丢数据**（2026-11-03）。
      结构新增的分区都是数组，`emptyFeed` 展开后天然补空 → 老快照照样能渲染。
      之前这里 `raw.v !== SNAPSHOT_VERSION` 直接 return null，于是「加一个字段/分区」就把
      所有用户的首页缓存清空一次（本文件这半个月 1→3 已经发生过两次），
      用户看到的就是「第二次打开又变回空白」。版本号现在只用于日志，落盘时写成新版本。
    */
    if (raw.v !== SNAPSHOT_VERSION) {
      console.warn(`[homeFeed] snapshot_v${raw.v}≠v${SNAPSHOT_VERSION}，按可用字段加载`)
    }
    const feed: HomeFeedSnapshot = { ...emptyFeed(source), ...raw, source }
    return hasContent(feed) ? feed : null
  } catch {
    return null
  }
}

export const loadForFirstFrame = async (source: FeedSource): Promise<HomeFeedSnapshot | null> => {
  const mem = memory.get(source)
  if (mem) return mem
  return readDisk(source)
}

/**
 * 增量合并：**新快照里空掉的区块保留上一次的内容**（2026-11-03 用户口径「在样式 B 上更新成 C」）。
 *
 * 一次拉取里某一路接口超时/风控失败是很常见的（`fetchFeed` 对每块单独 runCatching），
 * 若直接把整份新快照覆盖上去，这次没回来的区块会在界面和缓存里一起消失 —— 下次重启就只剩半页。
 * 代价：某个区块真的永久下线时，旧内容会一直留着，直到用户手动刷新时该块仍然空着
 * （清缓存的入口是设置里的清理，或者换登录身份）。
 */
const mergeFeed = (prev: HomeFeedSnapshot, next: HomeFeedSnapshot): HomeFeedSnapshot => ({
  ...next,
  featureCards: next.featureCards.length ? next.featureCards : prev.featureCards,
  playlists: next.playlists.length ? next.playlists : prev.playlists,
  boards: next.boards.length ? next.boards : prev.boards,
  newSongs: next.newSongs.length ? next.newSongs : prev.newSongs,
  homeRecommendSongs: next.homeRecommendSongs.length
    ? next.homeRecommendSongs
    : prev.homeRecommendSongs,
  kugouRecommendSongs: next.kugouRecommendSongs.length
    ? next.kugouRecommendSongs
    : prev.kugouRecommendSongs,
  artists: next.artists.length ? next.artists : prev.artists,
  mvs: next.mvs.length ? next.mvs : prev.mvs,
  newAlbums: next.newAlbums.length ? next.newAlbums : prev.newAlbums,
})

/**
 * 落盘一份首页快照，返回**实际生效的那一份**（可能和入参不同：见 `mergeFeed`）。
 * 调用方必须拿返回值去 `setFeed`，否则界面显示的会比缓存里少几块。
 */
export const saveFeed = (feed: HomeFeedSnapshot): HomeFeedSnapshot => {
  mustRefetch.delete(feed.source)
  const prev = memory.get(feed.source)
  const stored = prev ? mergeFeed(prev, feed) : feed
  markLoaded(stored.source, stored)
  void saveData(KEY_PREFIX + stored.source, { ...stored, v: SNAPSHOT_VERSION }).catch(() => {})
  return stored
}


const shuffle = <T>(arr: T[]): T[] => {
  const out = arr.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const uniqByKey = <T>(arr: T[], key: (v: T) => string): T[] => {
  const seen = new Set<string>()
  return arr.filter((item) => {
    const k = key(item)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

const songKey = (m: OnlineSong): string => {
  const raw = m as any
  return `${m.source}__${m.meta?.songId ?? raw.meta?.songmid ?? raw.songmid ?? m.id}`
}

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

const songPic = (s: OnlineSong): string => s.meta?.picUrl || (s as any).img || ''

const firstCover = (list: OnlineSong[]): string => {
  for (const s of list) {
    const url = songPic(s)
    if (url) return url
  }
  return ''
}

const normalizeSongs = (list: OnlineSong[]): OnlineSong[] => normalizeOnlineMusicInfo(list)

const settle = async <T>(label: string, task: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await task()
  } catch (e: any) {
    console.warn(`[homeFeed] ${label} 失败: ${e?.message ?? e}`)
    return fallback
  }
}

const warnIfEmpty = <T>(label: string, list: T[], hint: string): T[] => {
  if (!list.length) console.warn(`[homeFeed] ${label} 为空（${hint}）→ 界面该区块不会出现`)
  return list
}

const PLAZA_SORT_CANDIDATES: Record<FeedSource, string[]> = {
  tx: ['5', 'hot', ''],
  wy: ['hot', '5', ''],
  kg: ['5', 'hot', ''],
  kw: ['5', 'hot', ''],
  mg: ['5', 'hot', ''],
}

const fetchPlazaPlaylists = async (source: FeedSource): Promise<ListInfoItem[]> => {
  const songList: any = (musicSdk as any)[source]?.songList
  let plaza: ListInfoItem[] = []
  if (songList?.getList) {
    for (const sortId of PLAZA_SORT_CANDIDATES[source]) {
      const list = await settle(
        `plaza ${source} sort=${sortId || 'default'}`,
        async () => {
          const res = await songList.getList(sortId, '', 1)
          return (Array.isArray(res) ? res : (res?.list ?? [])) as ListInfoItem[]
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

const fetchBoards = async (source: FeedSource): Promise<BoardCard[]> => {
  const [boards, covers] = await Promise.all([
    settle(
      `boards ${source}`,
      async () => ((await (musicSdk as any)[source].leaderboard.getBoards())?.list ?? []) as any[],
      [] as any[]
    ),
    settle(`boardCovers ${source}`, () => fetchBoardCovers(source as BoardSourceId), new Map()),
  ])
  const out = boards.slice(0, BOARD_ROW_LIMIT).map((b) => ({
    bangid: String(b.bangid ?? b.id ?? ''),
    name: String(b.name ?? ''),
    cover: (covers as Map<string, string>).get(String(b.bangid ?? b.id ?? '')) ?? '',
  }))
  const missing = out.filter((b) => !b.cover).slice(0, 3)
  if (missing.length) {
    const urls = await Promise.all(
      missing.map((b) =>
        settle(
          `boardCoverFallback ${source}:${b.bangid}`,
          async () =>
            firstCover(
              ((await getListDetail(`${source}__${b.bangid}`, 1)).list ?? []) as OnlineSong[]
            ),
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
  return []
}

const fetchFeatureCards = async (source: FeedSource): Promise<FeatureCard[]> => {
  const cookie = (settingState.setting as any)[`common.${source}_cookie`] || ''
  const cards: FeatureCard[] = []

  if (source === 'tx') {
    const [daily, guess, radar, newSong] = await Promise.all([
      cookie
        ? settle(
            'tx 每日推荐 30 首',
            async () => ((await txDailyRec.getDailyRecommend())?.list ?? []) as OnlineSong[],
            [] as OnlineSong[]
          )
        : Promise.resolve([] as OnlineSong[]),
      settle(
        'tx 猜你喜欢',
        async () => (await txDailyRec.getGuessRecommend()).list ?? [],
        [] as OnlineSong[]
      ),
      cookie
        ? settle(
            'tx 雷达推荐',
            async () => (await txDailyRec.getRadarRecommend(1)).list ?? [],
            [] as OnlineSong[]
          )
        : Promise.resolve([] as OnlineSong[]),
      settle(
        'tx 推荐新歌',
        async () => (await txDailyRec.getRecommendNewsong()).list ?? [],
        [] as OnlineSong[]
      ),
    ])
    const push = (
      label: string,
      songs: OnlineSong[],
      background: string,
      stream?: 'guess' | 'radar'
    ) => {
      const list = uniqByKey(songs, songKey)
      if (!list.length) return
      const cover = firstCover(list)
      if (!cover) console.warn(`[homeFeed] tx 卡片「${label}」整列都没有封面 → 界面显示纯色块`)
      cards.push({
        id: `${source}:${label}`,
        label,
        songs: list,
        cover,
        background,
        stream,
      })
    }
    push('每日推荐 30 首', daily, FEATURE_CARD_BG.daily)
    push('猜你喜欢', guess, FEATURE_CARD_BG.txGuess, 'guess')
    push('雷达推荐', radar, FEATURE_CARD_BG.txRadar, 'radar')
    push('推荐新歌', newSong, FEATURE_CARD_BG.txNewSong)
    return cards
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
        background: FEATURE_CARD_BG.supplement,
      })
    }
    return cards
  }

  return []
}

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
            return (Array.isArray(r) ? r : (r?.list ?? [])) as OnlineSong[]
          },
          [] as OnlineSong[]
        )
      : Promise.resolve([] as OnlineSong[]),
    settle(
      'wy 推荐歌单',
      async () => {
        const r: any = await wyDailyRec.getRecPlaylists(cookie)
        return (Array.isArray(r) ? r : (r?.list ?? [])) as ListInfoItem[]
      },
      [] as ListInfoItem[]
    ),
    settle(
      'wy 私人FM',
      async () => {
        const res: any = await wy.extended.getPersonalFm()
        return (Array.isArray(res) ? res : (res?.list ?? [])) as OnlineSong[]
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

  const push = (label: string, songs: OnlineSong[], cover?: string, playlist?: ListInfoItem) => {
    const list = uniqByKey(guardSongs(`wy ${label}`, songs), songKey)
    if (!list.length) return
    const resolved = cover || firstCover(list)
    if (!resolved) console.warn(`[homeFeed] wy 卡片「${label}」整列都没有封面 → 界面显示纯色块`)
    cards.push({
      id: `wy:${label}`,
      label,
      songs: list,
      cover: resolved,
      background: FEATURE_CARD_BG.supplement,
      playlist,
    })
  }

  push('相似歌曲', similarSongs)
  const firstPlaylist = (recPlaylists as ListInfoItem[])[0]
  if (firstPlaylist) {
    const songs = await settle(
      'wy 推荐歌单歌曲',
      async () =>
        (
          ((await wy.songList.getListDetail(firstPlaylist.id, 1)?.list) ?? []) as OnlineSong[]
        ).slice(0, 10),
      [] as OnlineSong[]
    )
    push('歌单推荐', songs, firstPlaylist.img, firstPlaylist)
  }
  push('私人FM', personalFm)
  push('相似艺人', similarArtist)
  return cards
}

export const fetchFeed = async (source: FeedSource): Promise<HomeFeedSnapshot> => {
  const feed = emptyFeed(source)
  const cookie = (settingState.setting as any)[`common.${source}_cookie`] || ''
  const [
    featureCards,
    playlists,
    boards,
    newSongs,
    homeRecommendSongs,
    kugouRecommendSongs,
    artists,
    mvs,
    newAlbums,
  ] = await Promise.all([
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

  const extraCards =
    source === 'wy'
      ? await fetchNeteaseExtraCards(
          cookie,
          featureCards.find((c) => c.label === '每日推荐 30 首')?.songs ?? [],
          artists
        )
      : []

  feed.featureCards = [...featureCards, ...extraCards].map((card) => {
    const songs = normalizeSongs(card.songs)
    return { ...card, songs, cover: card.cover || firstCover(songs) }
  })
  feed.playlists = playlists
  feed.boards = boards
  feed.newSongs = uniqByKey(normalizeSongs(newSongs), songKey)
  feed.homeRecommendSongs = uniqByKey(normalizeSongs(homeRecommendSongs), songKey)
  feed.kugouRecommendSongs = uniqByKey(normalizeSongs(kugouRecommendSongs), songKey)
  feed.artists = artists
  feed.mvs = mvs
  feed.newAlbums = newAlbums
  feed.loginMark = loginMarkOf(source)
  feed.savedAt = Date.now()
  return feed
}
