import musicSdk from '@/utils/musicSdk'
import { normalizeOnlineMusicInfo } from '@/utils'
import settingState from '@/store/setting/state'
import { isOnlinePlatformVisible } from '@/core/onlineVisibility'
import { getData, getDataMultiple, saveData } from '@/plugins/storage'
import { getListDetail } from '@/core/leaderboard'
import type { ListInfoItem } from '@/store/songlist/state'
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import wyDailyRec from '@/utils/musicSdk/wy/dailyRec'
import kgDailyRec from '@/utils/musicSdk/kg/dailyRec'
import {
  getDailyRecommendation,
  getQQDailyCandidatesSnapshot,
  getRecommendationAccountKey,
  getRecommendationDayKey,
  preloadDailyRecommendation,
} from '@/core/dailyRecommendation'
import wyHomeFeed from '@/utils/musicSdk/wy/homeFeed'
import { fetchBoardCovers, type BoardSourceId } from './boardCovers'
import type { StylizedSelection } from './stylizedRec'
import { loadRoamSelection, randomRoamSelection, type RoamSelection } from './roamRec'

export type FeedSource = 'tx' | 'wy' | 'kg' | 'kw' | 'mg'

export type OnlineSong = LX.Music.MusicInfoOnline

export type FeedBlock =
  | 'feature'
  | 'playlists'
  | 'boards'
  | 'newSongs'
  | 'homeRecommend'
  | 'newAlbums'
  | 'kugouRecommend'
  | 'artists'
  | 'mvs'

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

export interface FeatureCard {
  id: string
  label: string
  songs: OnlineSong[]
  cover: string
  background: string
  playlist?: ListInfoItem
  qqDaily?: true
  /**
   * Recommendation stream source: tapping the card puts the songs already
   * fetched straight into the play queue (no detail page), and the queue can
   * load more at the bottom. Same interaction as QQ guess / radar.
   */
  stream?:
    | 'guess'
    | 'radar'
    | 'txNew'
    | 'wyNew'
    | 'wySimilar'
    | 'wyFm'
    | 'wyRoam'
    | 'wySimilarArtist'
    | 'kgGuess'
  /** Context needed by load-more: seed songId, artistId, or roam mode/scene */
  streamContext?: { songId?: string; artistId?: string; mode?: string; scene?: string }
  /** The daily card currently shows stylized recommendations */
  stylized?: boolean
  /** Action-only card (e.g. heartbeat): tapping runs the action instead of playing its songs */
  action?: 'heartbeat'
}

export const FEATURE_CARD_BG = {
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
  dailyDay?: string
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
  failures?: Partial<Record<FeedBlock, boolean>>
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
  (f.source === 'tx' && !!getQQDailyCandidatesSnapshot()?.playlistIds.length) ||
  f.playlists.length > 0 ||
  f.boards.length > 0 ||
  f.newSongs.length > 0 ||
  f.homeRecommendSongs.length > 0 ||
  f.kugouRecommendSongs.length > 0 ||
  f.artists.length > 0 ||
  f.mvs.length > 0 ||
  f.newAlbums.length > 0

const memory = new Map<FeedSource, HomeFeedSnapshot>()
const loadedMark = new Map<FeedSource, string>()

const cookieOf = (source: FeedSource): string =>
  (settingState.setting as any)[`common.${source}_cookie`] || ''

const hasDaily = (source: FeedSource): source is 'tx' | 'wy' | 'kg' =>
  source === 'tx' || source === 'wy' || source === 'kg'

const loginMarkOf = (source: FeedSource): string =>
  hasDaily(source) ? getRecommendationAccountKey(source) : ''

const isDailyCard = (card: FeatureCard) => card.label === '每日推荐'
const currentDay = getRecommendationDayKey

export const cachedFeed = (source: FeedSource): HomeFeedSnapshot | undefined => {
  const feed = memory.get(source)
  return feed && (feed.loginMark ?? '') === loginMarkOf(source) ? feed : undefined
}
export const isLoaded = (source: FeedSource): boolean =>
  loadedMark.get(source) === loginMarkOf(source) &&
  (!hasDaily(source) || memory.get(source)?.dailyDay === currentDay())
export const loadedMarkOf = (source: FeedSource): string => loadedMark.get(source) ?? ''
export const currentLoginMark = (source: FeedSource): string => loginMarkOf(source)

export const markLoaded = (source: FeedSource, feed: HomeFeedSnapshot): void => {
  memory.set(source, feed)
  loadedMark.set(source, loginMarkOf(source))
}

/**
 * Force the next visit to fetch again. The snapshot stays in memory on purpose: a manual
 * refresh must never blank the page, it only marks the content as due for an update.
 */
export const invalidate = (source?: FeedSource): void => {
  if (source) loadedMark.delete(source)
  else loadedMark.clear()
}

const KEY_PREFIX = 'v20__home_feed__'
const SNAPSHOT_VERSION = 20

const isKgSongMissingAlbum = (song: any): boolean =>
  song?.source === 'kg' && !(song?.meta?.albumName || song?.albumName)

const feedHasMissingKgAlbum = (feed: HomeFeedSnapshot): boolean => {
  for (const card of feed.featureCards) {
    if (card.songs?.some(isKgSongMissingAlbum)) return true
  }
  return (
    feed.newSongs.some(isKgSongMissingAlbum) ||
    feed.homeRecommendSongs.some(isKgSongMissingAlbum) ||
    feed.kugouRecommendSongs.some(isKgSongMissingAlbum)
  )
}

type StoredSnapshot = HomeFeedSnapshot & { v: number }

const feedFromStored = (
  source: FeedSource,
  raw: StoredSnapshot | null | undefined
): HomeFeedSnapshot | null => {
  if (!raw || (raw.loginMark ?? '') !== loginMarkOf(source)) return null
  if (raw.v !== SNAPSHOT_VERSION) {
    console.warn(
      `[UI][home_feed] snapshot_version_mismatch v${raw.v} != v${SNAPSHOT_VERSION}, load with available fields`
    )
  }
  const feed: HomeFeedSnapshot = { ...emptyFeed(source), ...raw, source, failures: undefined }
  if (source === 'tx' || (hasDaily(source) && feed.dailyDay !== currentDay())) {
    feed.featureCards = feed.featureCards.filter((card) => !isDailyCard(card))
  }
  if (feedHasMissingKgAlbum(feed)) return null
  return hasContent(feed) ? feed : null
}

const readDisk = async (source: FeedSource): Promise<HomeFeedSnapshot | null> => {
  try {
    return feedFromStored(source, await getData<StoredSnapshot>(KEY_PREFIX + source))
  } catch {
    return null
  }
}

export const loadForFirstFrame = async (source: FeedSource): Promise<HomeFeedSnapshot | null> => {
  const mem = cachedFeed(source)
  if (mem) return mem
  return readDisk(source)
}

/**
 * Put the cached feed back into memory before the first screen renders.
 *
 * The home feed is "welded" to the screen: what the user saw last time has to be there on
 * the first frame, not after a disk read and definitely not after a network round trip.
 * Loading here (during app init, before the home screen is pushed) is what makes
 * `cachedFeed()` synchronous when the page mounts. Only the platform that will be shown is
 * read, so boot pays for one snapshot instead of five.
 */
export const preloadHomeFeeds = async (only?: FeedSource): Promise<void> => {
  const pending = FEED_SOURCES.filter(({ id }) => (!only || id === only) && !memory.has(id))
  if (!pending.length) return
  try {
    const rows = (await getDataMultiple(
      pending.map(({ id }) => KEY_PREFIX + id)
    )) as unknown as Array<[string, StoredSnapshot | null]>
    rows.forEach(([, raw], index) => {
      const feed = feedFromStored(pending[index].id, raw)
      if (feed && !memory.has(feed.source)) memory.set(feed.source, feed)
    })
  } catch {
    // No snapshot is not an error: the page simply fetches on its own.
  }
}

const mergeFeed = (prev: HomeFeedSnapshot, next: HomeFeedSnapshot): HomeFeedSnapshot => ({
  ...next,
  featureCards: next.featureCards.length
    ? next.featureCards
    : prev.featureCards.filter((card) => !isDailyCard(card)),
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

const BLOCK_KEYS = [
  'featureCards',
  'playlists',
  'boards',
  'newSongs',
  'homeRecommendSongs',
  'kugouRecommendSongs',
  'artists',
  'mvs',
  'newAlbums',
] as const

const blockSignature = (key: (typeof BLOCK_KEYS)[number], list: any[]): string => {
  if (key === 'featureCards') {
    return (list as FeatureCard[])
      .map((card) =>
        [
          card?.id,
          card?.label,
          card?.stylized ? 1 : 0,
          card?.qqDaily ? 1 : 0,
          (card?.songs ?? []).map((song) => String(song?.id ?? '')).join(','),
        ].join('#')
      )
      .join('|')
  }
  return (list as Array<{ id?: unknown; name?: unknown; cover?: unknown; img?: unknown }>)
    .map((item) =>
      [item?.id, item?.name ?? '', item?.cover ?? item?.img ?? '']
        .map((v) => String(v ?? ''))
        .join('#')
    )
    .join('|')
}

/**
 * Take only the blocks that actually changed from a fresh snapshot.
 *
 * The page is "welded": an unchanged block keeps its previous array instance, so the
 * background refresh cannot replace (or visually churn) anything that did not change.
 * Returns `prev` itself when nothing changed, which also skips a re-render of the feed.
 */
export const applyFeedUpdate = (
  prev: HomeFeedSnapshot,
  next: HomeFeedSnapshot
): HomeFeedSnapshot => {
  if (prev.source !== next.source) return next
  // A different account means the whole page belongs to someone else: take it as-is.
  if ((prev.loginMark ?? '') !== (next.loginMark ?? '')) return next
  const merged = mergeFeed(prev, next)
  let updated: HomeFeedSnapshot | null = null
  for (const key of BLOCK_KEYS) {
    const prevList = prev[key] as any[]
    const nextList = merged[key] as any[]
    if (nextList === prevList) continue
    if (blockSignature(key, nextList) === blockSignature(key, prevList)) continue
    updated ??= { ...prev }
    ;(updated as any)[key] = nextList
  }
  if (JSON.stringify(prev.failures ?? null) !== JSON.stringify(next.failures ?? null)) {
    updated ??= { ...prev }
    updated.failures = next.failures
  }
  if (prev.dailyDay !== next.dailyDay) {
    updated ??= { ...prev }
    updated.dailyDay = next.dailyDay
  }
  return updated ?? prev
}

export const saveFeed = (feed: HomeFeedSnapshot): HomeFeedSnapshot => {
  const prev = memory.get(feed.source)
  if ((feed.loginMark ?? '') !== loginMarkOf(feed.source))
    return cachedFeed(feed.source) ?? emptyFeed(feed.source)
  const sameAccount = prev != null && (prev.loginMark ?? '') === (feed.loginMark ?? '')
  const snapshot =
    feed.source === 'tx' && feed.featureCards.some(isDailyCard)
      ? { ...feed, featureCards: feed.featureCards.filter((card) => !isDailyCard(card)) }
      : feed
  const stored = prev && sameAccount ? mergeFeed(prev, snapshot) : snapshot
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
  const meta = raw?.meta ?? {}
  const candidates = [meta.songId, meta.songmid, meta.hash, raw.songmid, raw.hash, m.id]
  const key = candidates.find((v) => v != null && v !== '' && v !== '0') ?? m.id
  return `${m.source}__${key}`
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

const recentFailures: string[] = []
const recordFailure = (label: string): void => {
  recentFailures.push(label)
  if (recentFailures.length > 200) recentFailures.splice(0, recentFailures.length - 200)
}

const settle = async <T>(label: string, task: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await task()
  } catch (e: any) {
    console.warn(`[UI][home_feed] ${label} failed: ${e?.message ?? e}`)
    recordFailure(label)
    return fallback
  }
}

const BLOCK_LABEL_PREFIXES: Record<FeedBlock, string[]> = {
  feature: [
    '每日推荐',
    '猜你喜欢',
    '雷达推荐',
    '推荐新歌',
    '相似歌曲',
    '漫游',
    '推荐歌单',
    '相似艺人',
    'recommendCards',
  ],
  playlists: ['plaza ', 'recommendPlaylists'],
  boards: ['boards ', 'boardCovers ', 'boardCoverFallback '],
  newSongs: ['newSongs', 'newSongBoard '],
  homeRecommend: ['主页推荐'],
  newAlbums: ['newAlbums'],
  kugouRecommend: ['歌曲推荐'],
  artists: ['artists '],
  mvs: ['mvFirst'],
}

const collectFailures = (labels: string[]): Partial<Record<FeedBlock, boolean>> => {
  const out: Partial<Record<FeedBlock, boolean>> = {}
  for (const label of labels) {
    for (const block of Object.keys(BLOCK_LABEL_PREFIXES) as FeedBlock[]) {
      if (BLOCK_LABEL_PREFIXES[block].some((part) => label.includes(part))) out[block] = true
    }
  }
  return out
}

const asSongList = (res: any): OnlineSong[] =>
  (Array.isArray(res) ? res : (res?.list ?? [])) as OnlineSong[]

const warnIfEmpty = <T>(label: string, list: T[], hint: string): T[] => {
  if (!list.length)
    console.warn(`[UI][home_feed] ${label} is empty (${hint}) -> this block will not render`)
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
        async () => asSongList(await kgDailyRec.getNewSongs()),
        [] as OnlineSong[]
      ),
      'kgDailyRec.getNewSongs 返回空'
    )
  }
  if (source === 'kw' || source === 'mg') {
    const boardId = NEW_SONG_BOARD_ID[source]
    if (!boardId) {
      console.warn(
        `[UI][home_feed] new_song_board ${source} no_board_id -> new song feed will not render`
      )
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

const fetchDailyCard = async (
  source: 'wy' | 'kg',
  options: { force?: boolean } = {}
): Promise<FeatureCard | undefined> => {
  const load = async () => (await preloadDailyRecommendation(source, options)).songs
  const account = getRecommendationAccountKey(source)
  let daily = source === 'kg' ? await settle('kg 每日推荐', load, [] as OnlineSong[]) : await load()
  if (source === 'kg' && daily.length < 5) {
    if (account !== getRecommendationAccountKey(source)) return
    daily = await settle(
      'kg 每日推荐(兜底)',
      async () => asSongList(await kgDailyRec.getEverydayRecommend()),
      [] as OnlineSong[]
    )
  }
  if (!daily.length) return
  const songs = uniqByKey(daily, songKey)
  return {
    id: `${source}:每日推荐`,
    label: '每日推荐',
    songs,
    cover: firstCover(songs),
    background: FEATURE_CARD_BG.daily,
  }
}

const fetchFeatureCards = async (
  source: FeedSource,
  forceDaily: boolean
): Promise<FeatureCard[]> => {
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
      stream?: FeatureCard['stream'],
      streamContext?: FeatureCard['streamContext']
    ) => {
      const list = uniqByKey(songs, songKey)
      if (!list.length) return
      const cover = firstCover(list)
      if (!cover)
        console.warn(
          `[UI][home_feed] tx_card "${label}" no cover in the whole column -> solid color block`
        )
      cards.push({
        id: `${source}:${label}`,
        label,
        songs: list,
        cover,
        background,
        stream,
        streamContext,
      })
    }
    push('每日推荐', daily, FEATURE_CARD_BG.daily)
    push('猜你喜欢', guess, FEATURE_CARD_BG.txGuess, 'guess')
    push('雷达推荐', radar, FEATURE_CARD_BG.txRadar, 'radar')
    // 2026-11-05 user: QQ "recommend new songs" also became a stream (one tap -> queue + load-more)
    push('推荐新歌', newSong, FEATURE_CARD_BG.txNewSong)
    return cards
  }

  if (source === 'wy') {
    const daily = await settle(
      'wy 每日推荐',
      () => fetchDailyCard('wy', { force: forceDaily }),
      undefined
    )
    return daily ? [daily] : []
  }

  if (source === 'kg') {
    const daily = await settle(
      'kg 每日推荐',
      () => fetchDailyCard('kg', { force: forceDaily }),
      undefined
    )
    if (daily) cards.push(daily)
    const list = daily?.songs ?? []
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
        stream: label === '猜你喜欢' ? 'kgGuess' : undefined,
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

  /** The similar-artist card shows the top songs of the first similar artist;
   *  remember that artist id so load-more can keep paging that artist. */
  let similarArtistSeedId: string | undefined
  const roam = (await loadRoamSelection()) ?? randomRoamSelection()
  const [similarSongs, roamSongs, recPlaylists, similarArtist] = await Promise.all([
    seedSongId
      ? settle(
          'wy 相似歌曲',
          async () => {
            const r: any = await wyDailyRec.getSimilarSongs(seedSongId, 30)
            const list = (Array.isArray(r) ? r : (r?.list ?? [])) as OnlineSong[]
            // Shuffle after each fetch so cover / first track is not always the same
            return shuffle(list)
          },
          [] as OnlineSong[]
        )
      : Promise.resolve([] as OnlineSong[]),
    settle(
      'wy 漫游',
      async () => {
        const res: any = await wy.extended.getRoamSongs({
          mode: roam.mode,
          submode: roam.submode,
          limit: 30,
        })
        return (Array.isArray(res) ? res : (res?.list ?? [])) as OnlineSong[]
      },
      [] as OnlineSong[]
    ),
    settle(
      'wy 推荐歌单',
      async () => {
        const r: any = await wyDailyRec.getRecPlaylists(cookie)
        return (Array.isArray(r) ? r : (r?.list ?? [])) as ListInfoItem[]
      },
      [] as ListInfoItem[]
    ),
    seedArtistId
      ? settle(
          'wy 相似艺人',
          async () => {
            const sims: any[] = (await wy.artist.getSimilar(seedArtistId)) ?? []
            if (!sims.length) return [] as OnlineSong[]
            // Pick among the top similar artists so the card does not always
            // show the same artist and the same hottest song.
            const pool = sims.slice(0, Math.min(8, sims.length))
            const pick = pool[Math.floor(Math.random() * pool.length)]
            const artistId = pick.id ?? pick.artistId
            if (!artistId) return [] as OnlineSong[]
            similarArtistSeedId = String(artistId) || undefined
            const res: any = await wy.artist.getSongs(artistId, 'hot', 30, 0)
            return shuffle((res?.list ?? []) as OnlineSong[])
          },
          [] as OnlineSong[]
        )
      : Promise.resolve([] as OnlineSong[]),
  ])

  const push = (
    label: string,
    songs: OnlineSong[],
    cover?: string,
    playlist?: ListInfoItem,
    stream?: FeatureCard['stream'],
    streamContext?: FeatureCard['streamContext']
  ) => {
    const list = uniqByKey(guardSongs(`wy ${label}`, songs), songKey)
    if (!list.length) return
    const resolved = cover || firstCover(list)
    if (!resolved)
      console.warn(
        `[UI][home_feed] wy_card "${label}" no cover in the whole column -> solid color block`
      )
    cards.push({
      id: `wy:${label}`,
      label,
      songs: list,
      cover: resolved,
      background: FEATURE_CARD_BG.supplement,
      playlist,
      stream,
      streamContext,
    })
  }

  // 2026-11-05: all four Netease cards became streams (same interaction as QQ guess)
  cards.push({
    id: 'wy:心动模式',
    label: '心动模式',
    songs: [],
    cover: '',
    background: '#FF4D6D',
    action: 'heartbeat',
  })
  push('相似歌曲', similarSongs, undefined, undefined, 'wySimilar')
  push('漫游', roamSongs, undefined, undefined, 'wyRoam', {
    mode: roam.mode,
    scene: roam.submode,
  })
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
  push('相似艺人', similarArtist, undefined, undefined, 'wySimilarArtist', {
    artistId: similarArtistSeedId,
  })
  return cards
}

const inflightFeed = new Map<
  FeedSource,
  { revision: number; day: string; task: Promise<HomeFeedSnapshot> }
>()
const revisions = new Map<FeedSource, number>()
const accountMarks = new Map<FeedSource, string>()

// The revision also rejects replies from before an A → B → A switch.
const observeAccount = (source: FeedSource) => {
  const mark = loginMarkOf(source)
  const prev = accountMarks.get(source)
  if (prev !== undefined && prev !== mark) {
    revisions.set(source, (revisions.get(source) ?? 0) + 1)
    memory.delete(source)
    invalidate(source)
  }
  accountMarks.set(source, mark)
  return { mark, revision: revisions.get(source) ?? 0 }
}

export const fetchFeed = (source: FeedSource, force = false): Promise<HomeFeedSnapshot> => {
  const { mark, revision } = observeAccount(source)
  const day = hasDaily(source) ? currentDay() : ''
  const running = inflightFeed.get(source)
  if (running?.revision === revision && running.day === day) return running.task
  const previous = memory.get(source)
  if (!force && previous && isLoaded(source)) return Promise.resolve(previous)

  const dailyOnly =
    !force && previous?.loginMark === mark && loadedMark.get(source) === mark && hasDaily(source)
  const task = (async () => {
    const feed = dailyOnly
      ? await refreshDailyCard(previous, day)
      : await buildFeed(source, mark, day, force)
    if (observeAccount(source).revision !== revision || (hasDaily(source) && currentDay() !== day))
      return emptyFeed(source)
    return dailyOnly || hasContent(feed) ? saveFeed(feed) : feed
  })().finally(() => {
    if (inflightFeed.get(source)?.task === task) inflightFeed.delete(source)
  })
  inflightFeed.set(source, { revision, day, task })
  return task
}

const refreshDailyCard = async (feed: HomeFeedSnapshot, day: string): Promise<HomeFeedSnapshot> => {
  const { source } = feed
  if (source === 'tx') {
    await settle('tx 每日推荐', () => preloadDailyRecommendation('tx'), undefined)
    return { ...feed, dailyDay: day }
  }
  if (source !== 'wy' && source !== 'kg') return feed
  const card = await settle(`${source} 每日推荐`, () => fetchDailyCard(source), undefined)
  const other = feed.featureCards.filter((item) => !isDailyCard(item))
  return { ...feed, dailyDay: day, featureCards: card ? [card, ...other] : other }
}

const accountSettingKeys = {
  'common.tx_cookie': 'tx',
  'common.wy_cookie': 'wy',
  'common.kg_cookie': 'kg',
} as const
let startedHomePreload = false

export const startHomeFeedPreload = (selected: FeedSource): void => {
  if (startedHomePreload) return
  startedHomePreload = true
  for (const source of RICH_SOURCES) observeAccount(source)

  global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>) => {
    for (const key of keys) {
      const source = accountSettingKeys[key as keyof typeof accountSettingKeys]
      if (!source) continue
      const previous = accountMarks.get(source)
      if (previous === observeAccount(source).mark) continue
      if (visibleFeedSources().some(({ id }) => id === source))
        void fetchFeed(source).catch(() => {})
    }
  })

  // Queue the network work after the launch call stack; only disk hydration is awaited by init.
  void Promise.resolve().then(async () => {
    await fetchFeed(selected).catch(() => {})
    const remaining = visibleFeedSources()
      .map(({ id }) => id)
      .filter(hasDaily)
    for (const source of remaining) {
      if (source !== selected) await fetchFeed(source).catch(() => {})
    }
  })
}

const buildFeed = async (
  source: FeedSource,
  loginMark: string,
  day: string,
  forceDaily: boolean
): Promise<HomeFeedSnapshot> => {
  const feed = emptyFeed(source)
  const failureStart = recentFailures.length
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
    fetchFeatureCards(source, forceDaily),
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
          async () => (await preloadDailyRecommendation('kg', { force: forceDaily })).songs,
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
          featureCards.find((c) => c.label === '每日推荐')?.songs ?? [],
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
  feed.failures = collectFailures(
    recentFailures.slice(failureStart).filter((label) => label.includes(source))
  )
  feed.loginMark = loginMark
  feed.dailyDay = day
  feed.savedAt = Date.now()
  return feed
}

export const fetchWyDailySongs = async (): Promise<OnlineSong[]> => {
  const cookie = cookieOf('wy')
  if (!cookie) return []
  const { songs } = await getDailyRecommendation('wy', { force: true })
  return uniqByKey(normalizeSongs(songs), songKey)
}

export const fetchWyStylizedSongs = async (selection: StylizedSelection): Promise<OnlineSong[]> => {
  const cookie = cookieOf('wy')
  if (!cookie) return []
  await wyDailyRec.saveStylizedTag(cookie, selection.categoryId, selection.tagIds)
  const songs = ((await wyDailyRec.getStylizedList(cookie))?.list ?? []) as OnlineSong[]
  return uniqByKey(normalizeSongs(songs), songKey)
}

export const fetchWyRoamSongs = async (selection: RoamSelection): Promise<OnlineSong[]> => {
  if (!cookieOf('wy')) return []
  const res: any = await (musicSdk as any).wy.extended.getRoamSongs({
    mode: selection.mode,
    submode: selection.submode,
    limit: 30,
  })
  const songs = (Array.isArray(res) ? res : (res?.list ?? [])) as OnlineSong[]
  return uniqByKey(normalizeSongs(songs), songKey)
}
