import { deps, type RecMusicInfo, type RecPlayStatsItem } from './deps'

/**
 * 个性化每日推荐引擎（平台无关）
 *
 * 流程（所有画像数据只保存在本机）：
 *   1. 读画像     - 种子艺人 + 从收听统计推断出的曲风词
 *   2. 拉候选池   - 在 kg / wy / tx 三平台搜索种子艺人与曲风词；
 *                  曲风搜索负责引入「陌生但风格契合」的歌手
 *   3. 打分排序   - 熟悉度*0.45 + 匹配度*0.55 + 风格探索加成；命中排除词先剔除
 *   4. 选 30 首   - 跨平台去重；每位歌手渐进式上限(3,4,5,6...)避免单一歌手霸榜；
 *                  最近推荐过的歌降权
 *
 * 画像每天从收听统计重建。「换一批」会强制换一批种子重新生成。
 * 无账号、无 AI key、无外部模型——只调用平台搜索接口。
 *
 * 说明：本文件不含任何 @/ 路径，移植时无需改动；所有项目耦合都在 ./deps.ts。
 */

export type MusicInfo = RecMusicInfo

export interface PersonalDailyRec {
  date: string
  songs: RecMusicInfo[]
  savedAt: number
  batch: number
}

interface TasteProfile {
  seedArtists: string[]
  styleWords: string[]
  excludeWords: string[]
  builtAt: number
}

const STORAGE_KEY = 'personalDailyRec.v2'
const PROFILE_KEY = 'personalDailyRec.profile.v2'
const HISTORY_KEY = 'personalDailyRec.history.v2'
const SEARCH_PLATFORMS = ['kg', 'wy', 'tx'] as const
const LIMIT = 30
const PER_ARTIST = 3
const SEARCH_LIMIT = 20
// 每首收藏的基础权重（低于一次完整收听，避免收藏压过长期收听习惯）
const LOVE_LIST_WEIGHT = 4
// 画像不限制歌手数量：所有有收听数据或被收藏的歌手都是种子。仅按批次限制每批搜索数量
// （控制请求量），并随「换一批」轮转，确保多批之后覆盖到全部种子歌手。
const SEED_SEARCH_PER_BATCH = 10
const STYLE_SEARCH_PER_BATCH = 4
const EXPLORE_BONUS = 0.12
const FAMILIAR_WEIGHT = 0.45
const MATCH_WEIGHT = 0.55
const HISTORY_KEEP = 120

let memory: PersonalDailyRec | null = null

const dateKey = (ts: number): string => {
  const d = new Date(ts)
  const m = `${d.getMonth() + 1}`.padStart(2, '0')
  const day = `${d.getDate()}`.padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

const midnight = (ts: number): number => {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

const daysBefore = (ts: number, days: number): number => {
  const d = new Date(ts)
  d.setDate(d.getDate() - days)
  return d.getTime()
}

const normalize = (s: string): string =>
  String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')

const infoKey = (info: RecMusicInfo): string => {
  const id = (info as any).id || info.meta?.songId || ''
  return `${info.source ?? ''}__${id || info.name || ''}__${normalize(info.singer)}`
}

const artistKey = (name: string): string => normalize(name)

const splitArtists = (singer: string): string[] =>
  String(singer || '')
    .split(/[,，、/&与和 feat\.? ft\.?]/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)

// 曲风词表：只用于在「常听歌曲的歌名/歌手/专辑/别名」里识别明确风格词。
// 刻意保持精简——曲风只作为弱辅助线索，并非完整分类器。
const STYLE_WORDS = [
  '流行', '摇滚', '民谣', '电子', '嘻哈', '说唱', '爵士', '古典', '抒情', '古风',
  '国风', '轻音乐', '纯音乐', '民乐', '蓝调', '布鲁斯', '朋克', '金属', '雷鬼',
  '乡村', '拉丁', '动漫', '游戏', '影视', '流行摇滚', 'indie', 'pop', 'rock',
  'jazz', 'hiphop', 'electronic', 'folk', 'classical', 'ballad',
  '粤语', '国语', '英语', '日语', '韩语', '二次元', '网络', 'remix', '钢琴',
  '吉他', '治愈', '伤感', '励志', '怀旧', '经典', '交响', '合唱', 'r&b',
]

interface ArtistScore {
  name: string
  score: number
}

/** 从最近 30 天收听统计 + 本地「我的收藏」歌单构建画像（无统计时回退到播放历史）。 */
const buildProfile = async (end: number): Promise<TasteProfile> => {
  let stats: RecPlayStatsItem[] = []
  try {
    await deps.loadPlayStats()
    stats = deps.getPlayStatsList()
  } catch {
    try {
      stats = await deps.getPlayStats()
    } catch {
      stats = []
    }
  }
  if (!stats.length) {
    try {
      const history = await deps.getPlayHistory()
      stats = history.map((h) => ({
        ...h,
        musicId: '',
        fingerprint: '',
      }))
    } catch {
      stats = []
    }
  }

  const start = daysBefore(end, 30)
  const artists = new Map<string, ArtistScore>()
  const styles = new Map<string, number>()
  for (const item of stats) {
    const playedAt = (item as any).playedAt || 0
    if (playedAt < start || playedAt >= end) continue
    const info = (item as any).musicInfo as RecMusicInfo | null
    if (!info) continue
    const seconds = Math.max(0, Math.min((item as any).playTime || 0, 900))
    const weight = 1 + Math.min(20, Math.round(seconds / 30))
    for (const artist of splitArtists(info.singer)) {
      const key = artistKey(artist)
      const row = artists.get(key) || { name: artist, score: 0 }
      row.score += weight
      artists.set(key, row)
    }
    const album = (info as any).album || info.meta?.albumName || ''
    const alias = (info as any).alias || ''
    const haystack = `${info.name || ''} ${info.singer || ''} ${album} ${alias}`
    for (const word of STYLE_WORDS) {
      if (haystack.toLowerCase().includes(word.toLowerCase())) {
        styles.set(word, (styles.get(word) || 0) + 1)
      }
    }
  }

  // 本地「我的收藏」歌单：与收听统计合并成同一份口味画像。收藏是用户主动标记，
  // 每首给固定权重；歌手拆分与曲风识别规则和收听记录一致。读取失败时静默降级。
  try {
    const loveList = (await deps.getLoveList()) || []
    for (const info of loveList) {
      if (!info) continue
      for (const artist of splitArtists(info.singer)) {
        const key = artistKey(artist)
        const row = artists.get(key) || { name: artist, score: 0 }
        row.score += LOVE_LIST_WEIGHT
        artists.set(key, row)
      }
      const album = (info as any).album || info.meta?.albumName || ''
      const alias = (info as any).alias || ''
      const haystack = `${info.name || ''} ${info.singer || ''} ${album} ${alias}`
      for (const word of STYLE_WORDS) {
        if (haystack.toLowerCase().includes(word.toLowerCase())) {
          styles.set(word, (styles.get(word) || 0) + 1)
        }
      }
    }
  } catch {
    // 收藏歌单不可用时不影响收听统计画像
  }

  // 不设上限：每个有收听数据或被收藏的歌手都是种子。搜索量在下方按批次节流，而非截断画像。
  const seedArtists = [...artists.values()]
    .sort((a, b) => b.score - a.score)
    .map((a) => a.name)
  const styleWords = [...styles.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => w)

  return { seedArtists, styleWords, excludeWords: [], builtAt: Date.now() }
}

/** 最近被推荐过的歌曲会被降权。 */
const loadRecentKeys = async (): Promise<Set<string>> => {
  try {
    const recent = await deps.getData<string[]>(HISTORY_KEY)
    return new Set(Array.isArray(recent) ? recent : [])
  } catch {
    return new Set()
  }
}

const saveRecentKeys = async (keys: string[]): Promise<void> => {
  try {
    await deps.saveData(HISTORY_KEY, keys.slice(-HISTORY_KEEP))
  } catch {
    // 非关键步骤
  }
}

interface Candidate {
  key: string
  info: RecMusicInfo
  familiarity: number
  match: number
  score: number
  platforms: number
  order: number
}

interface SearchTask {
  keyword: string
  kind: 'artist' | 'style'
  promise: Promise<RecMusicInfo[]>
}

/** 按批次轮转候选池，让每次「换一批」覆盖不同条目。 */
const rotate = <T>(pool: T[], batch: number, size: number): T[] => {
  if (!pool.length) return []
  const offset = ((batch - 1) * size) % pool.length
  const picked: T[] = []
  for (let i = 0; i < size && i < pool.length; i++) {
    picked.push(pool[(offset + i) % pool.length])
  }
  return picked
}

/**
 * 在三平台搜索种子艺人与曲风词并合并。
 * 种子艺人按批次轮转（画像本身不设上限），曲风搜索负责引入风格契合的新歌手。
 */
const pullCandidates = async (
  profile: TasteProfile,
  recent: Set<string>,
  batch: number
): Promise<Candidate[]> => {
  const seedKeys = new Set(profile.seedArtists.map(artistKey))
  const seedWords = new Set(
    profile.seedArtists.flatMap((name) => splitArtists(name).map(normalize)).filter(Boolean)
  )
  const styleWords = profile.styleWords.map(normalize)

  const batchArtists = rotate(profile.seedArtists, batch, SEED_SEARCH_PER_BATCH)
  // 曲风词只来自用户听歌历史（见 buildProfile）。
  const batchStyles = rotate(profile.styleWords, batch, STYLE_SEARCH_PER_BATCH)

  const tasks: SearchTask[] = []
  for (const source of SEARCH_PLATFORMS) {
    for (const artist of batchArtists) {
      tasks.push({
        keyword: artist,
        kind: 'artist',
        promise: deps.search(source, artist, 1, SEARCH_LIMIT).catch(() => []),
      })
    }
    for (const style of batchStyles) {
      tasks.push({
        keyword: style,
        kind: 'style',
        promise: deps.search(source, style, 1, SEARCH_LIMIT).catch(() => []),
      })
    }
  }
  const lists = await Promise.all(tasks.map((t) => t.promise))

  const rows = new Map<string, Candidate>()
  let order = 0
  for (let t = 0; t < tasks.length; t++) {
    const isStyleSearch = tasks[t].kind === 'style'
    const queryWord = normalize(tasks[t].keyword)
    for (const info of lists[t]) {
      if (!info) continue
      const singers = splitArtists(info.singer).map(normalize)
      const title = normalize(info.name)
      const haystack = `${title} ${singers.join(' ')}`

      // 排除过滤（当前为空：未排除任何歌手/关键词）。
      if (profile.excludeWords.some((w) => haystack.includes(normalize(w)))) continue

      const key = infoKey(info)
      const artistHit =
        singers.some((s) => seedKeys.has(s)) ||
        [...seedWords].some((w) => singers.some((s) => s.includes(w) || w.includes(s)))
      const familiarity = artistHit ? 1 : 0
      const styleHit = styleWords.reduce((n, w) => n + (haystack.includes(w) ? 1 : 0), 0)
      let match = Math.min(1, styleHit / 2)
      // 曲风搜索返回的歌曲本身就与曲风相关。
      if (isStyleSearch) match = Math.max(match, queryWord && haystack.includes(queryWord) ? 1 : 0.6)

      const score =
        familiarity * FAMILIAR_WEIGHT +
        match * MATCH_WEIGHT +
        (isStyleSearch && !artistHit ? EXPLORE_BONUS : 0)

      const existing = rows.get(key)
      if (existing) {
        existing.platforms += 1
        existing.familiarity = Math.max(existing.familiarity, familiarity)
        existing.match = Math.max(existing.match, match)
        existing.score = Math.max(
          existing.score,
          score,
          existing.familiarity * FAMILIAR_WEIGHT + existing.match * MATCH_WEIGHT
        )
      } else {
        rows.set(key, { key, info, familiarity, match, score, platforms: 1, order: order++ })
      }
    }
  }

  return [...rows.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.platforms - a.platforms ||
        Number(recent.has(b.key)) - Number(recent.has(a.key)) ||
        a.order - b.order
    )
    .map((c) => {
      // 最近推荐过的歌曲降权，让「换一批」更容易出现新歌。
      if (recent.has(c.key)) c.score -= 0.25
      return c
    })
    .sort((a, b) => b.score - a.score || a.order - b.order)
}

const pickSongs = (candidates: Candidate[]): RecMusicInfo[] => {
  const songs: RecMusicInfo[] = []
  const perArtist = new Map<string, number>()
  const seenSong = new Set<string>()

  // 渐进式上限(3,4,5...)而非直接跳到上限：即使候选不足，单个歌手也无法霸榜。
  for (let cap = PER_ARTIST; cap <= LIMIT && songs.length < LIMIT; cap++) {
    for (const c of candidates) {
      if (songs.length >= LIMIT) break
      const titleKey = `${normalize(c.info.name)}__${normalize(c.info.singer)}`
      if (seenSong.has(titleKey)) continue
      const artist = artistKey(c.info.singer)
      const used = perArtist.get(artist) || 0
      if (used >= cap) continue
      songs.push(c.info)
      seenSong.add(titleKey)
      perArtist.set(artist, used + 1)
    }
  }
  return songs.slice(0, LIMIT)
}

const build = async (date: string, batch: number): Promise<PersonalDailyRec> => {
  const end = midnight(Date.now())
  const profile = await buildProfile(end)
  const recent = await loadRecentKeys()
  const candidates = await pullCandidates(profile, recent, batch)
  const songs = pickSongs(candidates)

  // 记住本次结果，供下一批降权。
  await saveRecentKeys([...recent, ...songs.map(infoKey)])

  try {
    await deps.saveData(PROFILE_KEY, profile)
  } catch {
    // 非关键步骤
  }

  return { date, songs, savedAt: Date.now(), batch }
}

export const cachedPersonalDailyRec = (): PersonalDailyRec | null => memory

export const getPersonalDailyRec = async (force = false): Promise<PersonalDailyRec> => {
  const date = dateKey(Date.now())
  if (!force && memory?.date === date) return memory
  if (!force) {
    try {
      const stored = await deps.getData<PersonalDailyRec>(STORAGE_KEY)
      if (stored?.date === date && Array.isArray(stored.songs)) {
        memory = {
          date: stored.date,
          songs: stored.songs,
          savedAt: stored.savedAt ?? 0,
          batch: stored.batch ?? 1,
        }
        return memory
      }
    } catch {
      // 快照损坏则忽略，从收听数据重建。
    }
  }
  const nextBatch = force ? (memory?.date === date ? (memory?.batch ?? 1) + 1 : 1) : 1
  const next = await build(date, nextBatch)
  memory = next
  try {
    await deps.saveData(STORAGE_KEY, next)
  } catch {
    // 内存副本足够支撑本次启动。
  }
  return next
}

/** 「换一批」：强制重建，并记住上一批歌曲以便降权。 */
export const refreshPersonalDailyRec = (): Promise<PersonalDailyRec> => getPersonalDailyRec(true)

/** 供 UI 读取的配置，便于在你的页面里显示文案/配色。 */
export const RECOMMEND_CONFIG = {
  title: '私人甄选',
  coverTitle: '每日精选',
  subtitleEmpty: '多听几首歌，为你生成每日推荐',
  subtitleHint: '根据你的听歌记录生成',
  refreshedToast: '私人甄选已更新',
  emptyToast: '还没有足够的听歌记录',
  limit: LIMIT,
  perArtist: PER_ARTIST,
  platforms: [...SEARCH_PLATFORMS],
  weights: { familiar: FAMILIAR_WEIGHT, match: MATCH_WEIGHT, explore: EXPLORE_BONUS },
} as const
