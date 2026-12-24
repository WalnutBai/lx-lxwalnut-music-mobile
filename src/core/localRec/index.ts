import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import { readPlayStatsMonth, statsMonthsInRange, retentionStart } from '@/core/player/playStatsStore'

export interface RecSong {
  id: string
  name: string
  singer: string
  album?: string
}

export interface RecPrefs {
  strength: number
  dailyN: number
  radioN: number
  preferFav: boolean
}

export interface SongPlayStat {
  n: number
  last: number
  sec: number
}

export interface RecProfile {
  songPlays: Map<string, SongPlayStat>
  artistShare: Map<string, number>
  artistNames: Map<string, string>
  topArtist: string
  weekPlayed: number
  totalPlayed: number
  libraryLoaded: boolean
}

export const DAILY_N_OPTIONS = [60, 100, 150, 200, 300]
export const RADIO_N_OPTIONS = [20, 50, 100, 150, 200]
export const STRENGTH_OPTIONS = [0.5, 1, 1.5, 2]

const DAY_MS = 86400000

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

const normalizeName = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ')

const splitArtists = (singer: string | undefined | null): string[] => {
  if (!singer) return []
  return singer
    .split(/[\/、,&，;；|]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/未知|unknown/i.test(s))
}

export const getPrefs = (): RecPrefs => {
  const setting = settingState.setting
  const strengthNum = Number(setting['localRec.strength'])
  return {
    strength: isNaN(strengthNum) ? 1 : clamp(strengthNum, 0, 3),
    dailyN: clamp(Math.round(Number(setting['localRec.dailyN'] ?? 100) || 100), 20, 500),
    radioN: clamp(Math.round(Number(setting['localRec.radioN'] ?? 50) || 50), 10, 300),
    preferFav: setting['localRec.preferFav'] !== false,
  }
}

export const setPrefs = (patch: Partial<RecPrefs>) => {
  const next: Partial<LX.AppSetting> = {}
  const current = getPrefs()
  const merged = { ...current, ...patch }
  if (patch.strength != null) next['localRec.strength'] = clamp(merged.strength, 0, 3)
  if (patch.dailyN != null) next['localRec.dailyN'] = clamp(Math.round(merged.dailyN), 20, 500)
  if (patch.radioN != null) next['localRec.radioN'] = clamp(Math.round(merged.radioN), 10, 300)
  if (patch.preferFav != null) next['localRec.preferFav'] = merged.preferFav
  if (Object.keys(next).length) updateSetting(next)
}

export const getFavorites = (): string[] => settingState.setting['localRec.favorites'] ?? []
export const isFavorite = (id: string) => getFavorites().includes(id)

export const toggleFavorite = (id: string): boolean => {
  const favs = getFavorites()
  const exists = favs.includes(id)
  const next: Partial<LX.AppSetting> = {
    'localRec.favorites': exists ? favs.filter((s) => s !== id) : [...favs, id],
  }
  if (!exists) {
    const dislikes = getDislikes()
    if (dislikes.includes(id)) next['localRec.dislikes'] = dislikes.filter((s) => s !== id)
  }
  updateSetting(next)
  return !exists
}

export const removeFavorites = (ids: string[]) => {
  const idsSet = new Set(ids)
  const favs = getFavorites()
  const next = favs.filter((id) => !idsSet.has(id))
  if (next.length !== favs.length) updateSetting({ 'localRec.favorites': next })
}

export const getDislikes = (): string[] => settingState.setting['localRec.dislikes'] ?? []
export const isDisliked = (id: string) => getDislikes().includes(id)

export const toggleDislike = (id: string): boolean => {
  const list = getDislikes()
  const exists = list.includes(id)
  const next: Partial<LX.AppSetting> = {
    'localRec.dislikes': exists ? list.filter((s) => s !== id) : [...list, id],
  }
  if (!exists) {
    const favs = getFavorites()
    if (favs.includes(id)) next['localRec.favorites'] = favs.filter((s) => s !== id)
  }
  updateSetting(next)
  return !exists
}

export const clearDislikes = () => updateSetting({ 'localRec.dislikes': [] })

export const buildProfile = async (): Promise<RecProfile> => {
  const songPlays = new Map<string, SongPlayStat>()
  const artistPlays = new Map<string, number>()
  const artistDisplay = new Map<string, string>()
  const now = Date.now()
  const weekStart = now - 7 * DAY_MS
  let weekPlayed = 0
  let totalPlayed = 0

  for (const month of statsMonthsInRange(retentionStart(now), Infinity)) {
    const items = await readPlayStatsMonth(month).catch(error => {
      console.log('[LocalRec] stats_month_read_failed', month, String(error))
      return []
    })
    for (const item of items) {
      if (item.source !== 'local') continue
      const id = item.musicId
      if (!id) continue
      const playedAt = item.playedAt ?? 0
      const seconds = item.playTime ?? 0
      const stat = songPlays.get(id)
      if (stat) {
        stat.n += 1
        stat.sec += seconds
        if (playedAt > stat.last) stat.last = playedAt
      } else {
        songPlays.set(id, { n: 1, last: playedAt, sec: seconds })
      }
      totalPlayed += 1
      if (playedAt >= weekStart) weekPlayed += 1
      for (const artist of splitArtists(item.singer)) {
        const key = normalizeName(artist)
        if (!artistDisplay.has(key)) artistDisplay.set(key, artist)
        artistPlays.set(key, (artistPlays.get(key) ?? 0) + 1)
      }
    }
  }

  const artistShare = new Map<string, number>()
  let maxArtistPlays = 0
  let topArtist = ''
  for (const [key, n] of artistPlays) {
    if (n > maxArtistPlays) {
      maxArtistPlays = n
      topArtist = artistDisplay.get(key) ?? key
    }
  }
  if (maxArtistPlays > 0) {
    for (const [key, n] of artistPlays) artistShare.set(key, n / maxArtistPlays)
  }

  return {
    songPlays,
    artistShare,
    artistNames: artistDisplay,
    topArtist,
    weekPlayed,
    totalPlayed,
    libraryLoaded: true,
  }
}

const emptyProfile = (): RecProfile => ({
  songPlays: new Map(),
  artistShare: new Map(),
  artistNames: new Map(),
  topArtist: '',
  weekPlayed: 0,
  totalPlayed: 0,
  libraryLoaded: false,
})

// A weight of 24 matches affinity 1 (top artist): weight * 0.1875 equals affinity * 4.5
export const WEIGHT_SCALE = 24
const WEIGHT_FACTOR = 4.5 / WEIGHT_SCALE

export type ManualWeights = Record<string, number>

export const getManualWeights = (): ManualWeights =>
  settingState.setting['localRec.artistWeights'] ?? {}

export const setManualWeight = (key: string, value: number | null) => {
  const cur: ManualWeights = { ...getManualWeights() }
  if (value == null) delete cur[key]
  else cur[key] = clamp(Math.round(value * 10) / 10, 0, 30)
  updateSetting({ 'localRec.artistWeights': cur })
}

export const clearManualWeights = () => updateSetting({ 'localRec.artistWeights': {} })

export interface LearnedArtist {
  key: string
  name: string
  weight: number
  manual: boolean
}

export const getLearnedArtists = (profile: RecProfile, limit = 12): LearnedArtist[] => {
  const manual = getManualWeights()
  const list: LearnedArtist[] = []
  for (const [key, share] of profile.artistShare) {
    const auto = Math.round(share * WEIGHT_SCALE * 10) / 10
    const hasManual = manual[key] != null
    list.push({
      key,
      name: profile.artistNames.get(key) ?? key,
      weight: hasManual ? manual[key] : auto,
      manual: hasManual,
    })
  }
  for (const [key, value] of Object.entries(manual)) {
    if (!profile.artistShare.has(key)) {
      list.push({ key, name: key, weight: value, manual: true })
    }
  }
  return list.sort((a, b) => b.weight - a.weight).slice(0, limit)
}

const mulberry32 = (seed: number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const hashString = (value: string) => {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const todayKey = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const scoreSongs = (
  songs: RecSong[],
  profile: RecProfile,
  prefs: RecPrefs,
  rng: () => number,
  options: { avoidRecentDays?: number; floatRandom?: number } = {}
) => {
  const now = Date.now()
  const favorites = getFavorites()
  const dislikes = getDislikes()
  const manualWeights = getManualWeights()
  const avoidRecentDays = options.avoidRecentDays ?? 0
  const floatRandom = options.floatRandom ?? 2.4

  return songs
    .map((song) => {
      const randomPart = rng() * floatRandom
      if (dislikes.includes(song.id)) return { song, score: -1000 }

      let bonus = 0
      const songStat = profile.songPlays.get(song.id)
      const artistNames = splitArtists(song.singer)
      let weight = 0
      for (const artist of artistNames) {
        const key = normalizeName(artist)
        const manual = manualWeights[key]
        const auto = (profile.artistShare.get(key) ?? 0) * WEIGHT_SCALE
        weight = Math.max(weight, manual != null ? manual : auto)
      }
      bonus += Math.min(weight, 30) * WEIGHT_FACTOR

      if (favorites.includes(song.id)) bonus += prefs.preferFav ? 3.2 : 1.1

      if (songStat) {
        bonus += Math.min(songStat.n, 8) * 0.3
        const days = (now - songStat.last) / DAY_MS
        if (days < 1) bonus -= 2.4
        else if (days < 3) bonus -= 1.1
        else if (days < 7) bonus -= 0.35
        if (avoidRecentDays > 0 && days < avoidRecentDays) bonus -= 3
      }

      const learned = bonus * clamp(prefs.strength, 0, 3)
      return { song, score: randomPart + learned }
    })
    .sort((a, b) => b.score - a.score)
}

const pickDiverse = (
  ranked: Array<{ song: RecSong; score: number }>,
  count: number,
  rng: () => number
): RecSong[] => {
  const picked: RecSong[] = []
  const artistCount = new Map<string, number>()
  const perArtistCap = count > 20 ? Math.max(2, Math.ceil(count * 0.22)) : count
  for (const item of ranked) {
    if (picked.length >= count) break
    if (item.score <= -500) continue
    const artistKey = normalizeName(splitArtists(item.song.singer)[0] ?? item.song.singer ?? '')
    const used = artistCount.get(artistKey) ?? 0
    if (used >= perArtistCap) continue
    artistCount.set(artistKey, used + 1)
    picked.push(item.song)
  }
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = picked[i]
    picked[i] = picked[j]
    picked[j] = tmp
  }
  return picked
}

interface DailyCache {
  date: string
  ids: string[]
  salt: number
}

const getDailyCache = (): DailyCache | null => {
  const cache = settingState.setting['localRec.dailyCache']
  if (!cache || !Array.isArray(cache.ids)) return null
  return cache
}

export const bumpDailySalt = async () => {
  const cache = getDailyCache()
  updateSetting({
    'localRec.dailyCache': {
      date: cache?.date ?? todayKey(),
      ids: cache?.ids ?? [],
      salt: (cache?.salt ?? 0) + 1,
    },
  })
}

export const getDailySongs = async (
  songs: RecSong[],
  options: { force?: boolean; count?: number } = {}
): Promise<RecSong[]> => {
  const prefs = getPrefs()
  const count = clamp(options.count ?? prefs.dailyN, 1, 500)
  const date = todayKey()
  const cache = getDailyCache()
  const sameDay = cache?.date === date && !options.force
  if (sameDay && cache && cache.ids.length) {
    const byId = new Map(songs.map((s) => [s.id, s]))
    const cached = cache.ids.map((id) => byId.get(id)).filter((s): s is RecSong => !!s)
    if (cached.length >= Math.min(count, songs.length)) return cached.slice(0, count)
  }

  const profile = await buildProfile()
  const salt = cache?.date === date ? cache.salt + (options.force ? 1 : 0) : 0
  const rng = mulberry32(hashString(`${date}#${salt}`))
  const ranked = scoreSongs(songs, profile, prefs, rng, { avoidRecentDays: 0 })
  const daily = pickDiverse(ranked, count, rng)
  updateSetting({
    'localRec.dailyCache': { date, ids: daily.map((s) => s.id), salt },
  })
  return daily
}

export const generateRadioSongs = async (songs: RecSong[], count?: number): Promise<RecSong[]> => {
  const prefs = getPrefs()
  const want = clamp(count ?? prefs.radioN, 1, 300)
  const profile = await buildProfile()
  const rng = mulberry32((Date.now() ^ hashString('radio')) >>> 0)
  let ranked = scoreSongs(songs, profile, prefs, rng, {
    avoidRecentDays: 1,
    floatRandom: 3.2,
  })
  let pool = pickDiverse(ranked, want, rng)
  if (pool.length < Math.min(want, songs.length)) {
    ranked = scoreSongs(songs, profile, prefs, rng, { floatRandom: 3.2 })
    const extra = pickDiverse(ranked, want, rng)
    const ids = new Set(pool.map((s) => s.id))
    for (const song of extra) {
      if (pool.length >= want) break
      if (ids.has(song.id)) continue
      ids.add(song.id)
      pool.push(song)
    }
  }
  return pool
}

export const getProfileForDisplay = async (): Promise<RecProfile> => {
  try {
    return await buildProfile()
  } catch {
    return emptyProfile()
  }
}
