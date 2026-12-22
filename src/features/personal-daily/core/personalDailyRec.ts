import {
  capturePersonalDailyScope,
  deps,
  getEnabledPersonalDailyPlatforms,
  PERSONAL_DAILY_SEARCH_CONCURRENCY,
  PERSONAL_DAILY_SEARCH_TIMEOUT_MS,
  persistPersonalDailyResult,
  subscribePersonalDailyInvalidation,
  type PersonalDailyScope,
  type RecMusicInfo,
  type RecPlayStatsItem,
} from './deps'

/**
 * 个性化每日推荐引擎（平台无关）
 *
 * 流程（所有画像数据只保存在本机）：
 *   1. 读画像     - 种子艺人(带熟悉度分) + 种子歌曲池(收藏/高频收听) + 曲风词
 *   2. 拉候选池   - 四平台(酷狗/网易云/QQ/酷我)搜艺人/曲风/种子歌名；收藏歌直接入池
 *   3. 打分排序   - 熟悉度*0.35 + 种子相似*0.35 + 曲风匹配*0.20 + 新鲜度*0.10 + 探索加成
 *   4. 选 30 首   - 跨平台去重；每位歌手渐进式上限(3,4,5,6...)避免单一歌手霸榜；
 *                  最近推荐过的歌降权
 *
 * 【smart-v1 改进】收藏歌/高频收听歌本身成为种子并直接进候选；熟悉度由二值改为
 * 基于歌手权重分(log 归一化)的连续值；新增以歌搜歌与种子相似度打分项。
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

interface SeedSong {
  key: string
  info: RecMusicInfo
  weight: number
  plays: number
  bestComplete: number
  isLove: boolean
}

interface TasteProfile {
  seedArtists: ArtistScore[]
  seedSongs: SeedSong[]
  // 完整的种子歌 key 集合（收藏歌 + 高频收听歌，不受 MAX_SEED_SONGS 截断影响）。
  // 用于精确判定「新歌」，避免收藏/高频歌超过 60 首时被误判为新歌。
  allSeedKeys: string[]
  styleWords: string[]
  excludeWords: string[]
  builtAt: number
}

const STORAGE_KEY = 'personalDailyRec.v2'
const PROFILE_KEY = 'personalDailyRec.profile.v2'
const HISTORY_KEY = 'personalDailyRec.history.v2'
const SEARCH_PLATFORMS = ['kg', 'wy', 'tx', 'kw'] as const
const LIMIT = 30
const PER_ARTIST = 3
const SEARCH_LIMIT = 20
// 每首收藏的基础权重（低于一次完整收听，避免收藏压过长期收听习惯）
const LOVE_LIST_WEIGHT = 4
// 画像不限制歌手数量：所有有收听数据或被收藏的歌手都是种子。仅按批次限制每批搜索数量
// （控制请求量），并随「换一批」轮转，确保多批之后覆盖到全部种子歌手。
const SEED_SEARCH_PER_BATCH = 10
const STYLE_SEARCH_PER_BATCH = 4
// 每批用于「以歌搜歌」的种子歌曲数；歌名搜索负责找到同曲其他版本/同风格曲目
const SONG_SEARCH_PER_BATCH = 6
// 种子歌曲池上限：收藏歌 + 高频收听歌，控制画像体积与搜索量
const MAX_SEED_SONGS = 60
// 判定「高频收听」的门槛：30 天内播放次数达到该值才进种子歌曲池
const MIN_PLAY_COUNT = 2
const EXPLORE_BONUS = 0.12
const FAMILIAR_WEIGHT = 0.35
const SEED_SIM_WEIGHT = 0.35
const MATCH_WEIGHT = 0.2
const FRESH_WEIGHT = 0.1
const HISTORY_KEEP = 120
// 低于 2 分钟的歌曲（片段 / 短视频 BGM / 纯前奏）不进入推荐
const MIN_DURATION_SEC = 120
// 新歌保底：从「口味契合的新歌」里，每张歌单先预留最多 25 首。
// 新歌 = 不在收藏歌单、也不在高频收听池；只挑曲风与画像匹配的，宁可不足也不随机塞歌。
// 这是保底下限而非上限：预留后补齐阶段对所有候选开放，契合口味的新歌可继续入选，总数不封顶。
const DISCOVERY_QUOTA = 25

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

// 清洗歌名：去掉 feat./ft. 及版本后缀（Live/伴奏/Remix/翻唱等），让同一首歌
// 在不同平台、不同版本写法收敛到同一个歌名身份。
const cleanTitle = (name: string): string => {
  let t = String(name || '').toLowerCase()
  t = t.replace(/[\(（]?\s*(feat\.?|ft\.?|featuring)\b.*$/i, '')
  t = t.replace(
    /[\(（][^)）]*(live|现场|演唱会|acoustic|伴奏|inst\.?|remix|dj|版|cover|翻唱)[^)）]*[)）]/gi,
    ''
  )
  t = t.replace(
    /[-—_－\s]+(live|现场版?|演唱会版?|acoustic|伴奏|inst\.?|remix|dj版?|cover|翻唱版?)([\s-]|$)/gi,
    ' '
  )
  t = t.replace(/[\(（][^)）]*[)）]/g, '')
  return normalize(t)
}

// 跨平台歌曲身份键：清洗后的歌名 + 歌手，不带 source / 平台 id。
// 同一首歌在 kg / wy / tx / kw 会收敛到同一个 key，候选合并时只保留一条，
// 避免同一首歌在不同平台重复推荐。
const infoKey = (info: RecMusicInfo): string => {
  const title = cleanTitle(info.name)
  const artist = normalize(info.singer || '')
  if (!title) return `${info.source ?? ''}__${(info as any).id || ''}`
  return `${title}__${artist}`
}

// 歌名身份键：只按清洗后的歌名，不含歌手。同一歌名即便歌手不同、版本不同，
// 一份歌单里也只保留一首。
const titleIdentityKey = (info: RecMusicInfo): string => cleanTitle(info.name)

// 解析歌曲时长（秒），兼容 "mm:ss" 字符串、数字秒和 meta.interval。
const songDurationSec = (info: RecMusicInfo): number => {
  const raw: any = (info as any).interval ?? (info as any).meta?.interval ?? ''
  if (typeof raw === 'number') return raw > 0 ? raw : 0
  const str = String(raw || '').trim()
  if (!str) return 0
  const parts = str.split(':').map((p) => Number(p) || 0)
  if (parts.length >= 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return Number(str) || 0
}

// 时长过滤：明确短于阈值的剔除；时长未知(<=0)时保留，避免误杀没有时长字段的结果。
const isDurationOk = (info: RecMusicInfo): boolean => {
  const sec = songDurationSec(info)
  return sec <= 0 || sec >= MIN_DURATION_SEC
}

const artistKey = (name: string): string => normalize(name)

const splitArtists = (singer: string): string[] =>
  String(singer || '')
    .split(/[,，、/&与和]|\s+(?:feat|ft)\.?\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)

// 曲风词表：只用于在「常听歌曲的歌名/歌手/专辑/别名」里识别明确风格词。
// 刻意保持精简——曲风只作为弱辅助线索，并非完整分类器。
const STYLE_WORDS = [
  '流行',
  '摇滚',
  '民谣',
  '电子',
  '嘻哈',
  '说唱',
  '爵士',
  '古典',
  '抒情',
  '古风',
  '国风',
  '轻音乐',
  '纯音乐',
  '民乐',
  '蓝调',
  '布鲁斯',
  '朋克',
  '金属',
  '雷鬼',
  '乡村',
  '拉丁',
  '动漫',
  '游戏',
  '影视',
  '流行摇滚',
  'indie',
  'pop',
  'rock',
  'jazz',
  'hiphop',
  'electronic',
  'folk',
  'classical',
  'ballad',
  '粤语',
  '国语',
  '英语',
  '日语',
  '韩语',
  '二次元',
  '网络',
  'remix',
  '钢琴',
  '吉他',
  '治愈',
  '伤感',
  '励志',
  '怀旧',
  '经典',
  '交响',
  '合唱',
  'r&b',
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
  // 歌曲级聚合：同一首歌在 30 天内的播放次数与最高完成度，作为「高频收听」种子来源。
  const songAgg = new Map<string, { info: RecMusicInfo; plays: number; bestComplete: number }>()
  for (const item of stats) {
    const playedAt = (item as any).playedAt || 0
    if (playedAt < start || playedAt >= end) continue
    const info = (item as any).musicInfo as RecMusicInfo | null
    if (!info) continue
    const seconds = Math.max(0, Math.min((item as any).playTime || 0, 900))
    const maxTime = Math.max(1, Number((item as any).maxTime) || 0)
    const complete = Math.min(1, seconds / maxTime)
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
    // 聚合到歌曲维度
    const sKey = infoKey(info)
    const prev = songAgg.get(sKey)
    if (prev) {
      prev.plays += 1
      prev.bestComplete = Math.max(prev.bestComplete, complete)
    } else {
      songAgg.set(sKey, { info, plays: 1, bestComplete: complete })
    }
  }

  // 本地「我的收藏」歌单：歌手加分 + 作为最高优先级的种子歌曲。
  let loveList: RecMusicInfo[] = []
  try {
    loveList = (await deps.getLoveList()) || []
    for (const info of loveList) {
      if (!info) continue
      for (const artist of splitArtists(info.singer)) {
        const aKey = artistKey(artist)
        const row = artists.get(aKey) || { name: artist, score: 0 }
        row.score += LOVE_LIST_WEIGHT
        artists.set(aKey, row)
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

  // 构建种子歌曲池：收藏歌权重最高；高频/高完成度收听歌按「次数 × 完成度」打分。
  const seedSongs: SeedSong[] = []
  const addSeed = (
    info: RecMusicInfo,
    weight: number,
    plays: number,
    bestComplete: number,
    isLove: boolean
  ) => {
    const key = infoKey(info)
    if (!key || !info.name) return
    const prev = seedSongs.find((s) => s.key === key)
    if (prev) {
      prev.weight = Math.max(prev.weight, weight)
      prev.isLove = prev.isLove || isLove
      prev.plays = Math.max(prev.plays, plays)
      prev.bestComplete = Math.max(prev.bestComplete, bestComplete)
      return
    }
    seedSongs.push({ key, info, weight, plays, bestComplete, isLove })
  }
  // 收藏歌：直接给高权重，确保进入候选池。
  for (const info of loveList) {
    if (!info) continue
    const k = infoKey(info)
    const agg = songAgg.get(k)
    addSeed(info, 10, agg?.plays || 0, agg?.bestComplete || 1, true)
  }
  // 高频收听歌：次数 × 完成度，log 压缩防止单曲循环霸榜。
  for (const { info, plays, bestComplete } of songAgg.values()) {
    if (plays < MIN_PLAY_COUNT && bestComplete < 0.8) continue
    const weight = Math.log2(1 + plays) * (0.5 + 0.5 * bestComplete)
    addSeed(info, weight, plays, bestComplete, false)
  }
  seedSongs.sort((a, b) => Number(b.isLove) - Number(a.isLove) || b.weight - a.weight)
  // 完整种子集合先存下来，再截断用于候选注入/搜索的 seedSongs。
  const allSeedKeys = seedSongs.map((s) => s.key)
  const limitedSeeds = seedSongs.slice(0, MAX_SEED_SONGS)

  // 不设上限：每个有收听数据或被收藏的歌手都是种子。搜索量在下方按批次节流，而非截断画像。
  const seedArtists = [...artists.values()].sort((a, b) => b.score - a.score)
  const styleWords = [...styles.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => w)

  return {
    seedArtists,
    seedSongs: limitedSeeds,
    allSeedKeys,
    styleWords,
    excludeWords: [],
    builtAt: Date.now(),
  }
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

interface Candidate {
  key: string
  info: RecMusicInfo
  familiarity: number
  seedSim: number
  fresh: number
  match: number
  score: number
  platforms: number
  order: number
  // 是否为种子歌（在收藏歌单或高频收听池里）。用于精确判定「新歌」，
  // 不受「以歌搜歌」给 seedSim 加成的影响。
  isSeedSong: boolean
}

interface SearchTask {
  keyword: string
  kind: 'artist' | 'style' | 'song'
  source: (typeof SEARCH_PLATFORMS)[number]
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
 * 在四平台（酷狗/网易云/QQ/酷我）搜索种子艺人 / 曲风词 / 种子歌曲名并合并。
 * 种子艺人与歌曲按批次轮转（画像本身不设上限）；曲风搜索负责引入风格契合的新歌手；
 * 歌名搜索负责找到收藏 / 高频收听歌曲的同曲版本与相近曲目。
 */
const pullCandidates = async (
  profile: TasteProfile,
  recent: Set<string>,
  batch: number,
  scope: PersonalDailyScope,
  isCurrent: () => boolean
): Promise<Candidate[]> => {
  // 歌手熟悉度查找表：artistKey -> 归一化前的累计分，稍后 log 归一化到 0~1。
  const artistScore = new Map<string, number>()
  let maxArtistScore = 1
  for (const a of profile.seedArtists) {
    artistScore.set(artistKey(a.name), a.score)
    if (a.score > maxArtistScore) maxArtistScore = a.score
  }
  const seedWords = new Set(
    profile.seedArtists.flatMap((a) => splitArtists(a.name).map(normalize)).filter(Boolean)
  )
  const styleWords = profile.styleWords.map(normalize)

  // 种子歌曲查找表：命中即视为高相似（收藏 > 高频收听，用 weight 区分）。
  // 完整种子集合（含被 MAX_SEED_SONGS 截断的部分），用于精确判定新歌。
  // 兼容旧缓存 profile 缺少 allSeedKeys 的情况，至少回退到截断后的种子歌。
  const seedKeySet = new Set<string>(
    profile.allSeedKeys?.length ? profile.allSeedKeys : profile.seedSongs.map((s) => s.key)
  )
  const seedSongMap = new Map<string, SeedSong>()
  const seedSongTitle = new Map<string, SeedSong>()
  let maxSeedWeight = 1
  for (const s of profile.seedSongs) {
    seedSongMap.set(s.key, s)
    seedSongTitle.set(`${cleanTitle(s.info.name)}__${normalize(s.info.singer)}`, s)
    if (s.weight > maxSeedWeight) maxSeedWeight = s.weight
  }

  const batchArtists = rotate(profile.seedArtists, batch, SEED_SEARCH_PER_BATCH)
  const batchStyles = rotate(profile.styleWords, batch, STYLE_SEARCH_PER_BATCH)
  const batchSongs = rotate(profile.seedSongs, batch, SONG_SEARCH_PER_BATCH)

  const platforms = getEnabledPersonalDailyPlatforms(SEARCH_PLATFORMS)
  if (!isCurrent()) return []
  const tasks: SearchTask[] = []
  const seen = new Set<string>()
  const add = (keyword: string, kind: SearchTask['kind']) => {
    const key = normalize(keyword)
    if (!platforms.length || !key || seen.has(key)) return
    seen.add(key)
    tasks.push({ keyword, kind, source: platforms[(tasks.length + batch - 1) % platforms.length] })
  }
  for (const artist of batchArtists) add(artist.name, 'artist')
  for (const style of batchStyles) add(style, 'style')
  for (const song of batchSongs) add(song.info.name, 'song')

  const deadline = Date.now() + PERSONAL_DAILY_SEARCH_TIMEOUT_MS
  let hadResponse = false
  const context = {
    deadline,
    scope,
    isCurrent,
    onResponse: () => {
      hadResponse = true
    },
  }
  const lists: RecMusicInfo[][] = tasks.map(() => [])
  let next = 0
  const worker = async () => {
    while (next < tasks.length && isCurrent() && Date.now() < deadline) {
      const index = next++
      const { source, keyword } = tasks[index]
      lists[index] = await deps.search(source, keyword, 1, SEARCH_LIMIT, context).catch(() => [])
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(tasks.length, PERSONAL_DAILY_SEARCH_CONCURRENCY) }, worker)
  )
  if (!isCurrent() || (tasks.length && !hadResponse)) return []

  const rows = new Map<string, Candidate>()
  let order = 0
  // 计算候选分数的统一函数，合并时复用，保证打分口径一致。
  const calcScore = (c: Pick<Candidate, 'familiarity' | 'seedSim' | 'fresh' | 'match'>): number =>
    c.familiarity * FAMILIAR_WEIGHT +
    c.seedSim * SEED_SIM_WEIGHT +
    c.fresh * FRESH_WEIGHT +
    c.match * MATCH_WEIGHT

  for (let t = 0; t < tasks.length; t++) {
    const kind = tasks[t].kind
    const isStyleSearch = kind === 'style'
    const queryWord = normalize(tasks[t].keyword)
    for (const info of lists[t]) {
      if (!info) continue
      // 时长低于 2 分钟的歌曲不进入候选池。
      if (!isDurationOk(info)) continue
      const singers = splitArtists(info.singer).map(normalize)
      const title = normalize(info.name)
      const haystack = `${title} ${singers.join(' ')}`

      // 排除过滤（当前为空：未排除任何歌手/关键词）。
      if (profile.excludeWords.some((w) => haystack.includes(normalize(w)))) continue

      const key = infoKey(info)
      // 熟悉度：命中种子的歌手，按累计分 log 归一化到 0~1；未命中为 0。
      const hitScores = singers.map((s) => artistScore.get(s) || 0).filter((n) => n > 0)
      const fuzzyHit =
        !hitScores.length &&
        [...seedWords].some((w) => singers.some((s) => s.includes(w) || w.includes(s)))
      const familiarity = hitScores.length
        ? Math.log1p(Math.max(...hitScores)) / Math.log1p(maxArtistScore)
        : fuzzyHit
          ? 0.35
          : 0

      // 种子相似度：命中收藏/高频收听歌曲本身或其同曲版本，按 weight 归一化。
      const seed =
        seedSongMap.get(key) ||
        seedSongTitle.get(`${cleanTitle(info.name)}__${normalize(info.singer)}`)
      let seedSim = seed ? 0.5 + 0.5 * (seed.weight / maxSeedWeight) : 0
      // 歌名搜索返回的歌，若与查询词同曲/同词，额外加成。
      if (kind === 'song' && title && (title === queryWord || title.includes(queryWord))) {
        seedSim = Math.max(seedSim, 0.7)
      }

      // 新鲜度：收藏歌 / 高频收听歌本身就是明确偏好，给满值；搜索同曲给部分值。
      const fresh = seed?.isLove ? 1 : seed ? 0.7 : kind === 'song' ? 0.4 : 0

      const styleHit = styleWords.reduce((n, w) => n + (haystack.includes(w) ? 1 : 0), 0)
      let match = Math.min(1, styleHit / 2)
      // 曲风搜索返回的歌曲本身就与曲风相关。
      if (isStyleSearch)
        match = Math.max(match, queryWord && haystack.includes(queryWord) ? 1 : 0.6)

      const explore = isStyleSearch && !hitScores.length ? EXPLORE_BONUS : 0
      const score = calcScore({ familiarity, seedSim, fresh, match }) + explore

      const existing = rows.get(key)
      if (existing) {
        existing.platforms += 1
        existing.familiarity = Math.max(existing.familiarity, familiarity)
        existing.seedSim = Math.max(existing.seedSim, seedSim)
        existing.fresh = Math.max(existing.fresh, fresh)
        existing.match = Math.max(existing.match, match)
        existing.score = Math.max(existing.score, score, calcScore(existing))
      } else {
        rows.set(key, {
          key,
          info,
          familiarity,
          seedSim,
          fresh,
          match,
          score,
          platforms: 1,
          order: order++,
          isSeedSong: seedKeySet.has(key),
        })
      }
    }
  }

  // 收藏 / 种子歌曲若未被搜索结果覆盖，直接注入候选，确保真正喜欢的歌一定进池。
  for (const seed of profile.seedSongs) {
    // 收藏 / 高频歌里若有低于 2 分钟的短版，同样不注入。
    if (!isDurationOk(seed.info)) continue
    const existing = rows.get(seed.key)
    const directFam = 1
    const directSeedSim = 0.5 + 0.5 * (seed.weight / maxSeedWeight)
    const directFresh = seed.isLove ? 1 : 0.8
    const directScore = calcScore({
      familiarity: directFam,
      seedSim: directSeedSim,
      fresh: directFresh,
      match: 0,
    })
    if (existing) {
      existing.familiarity = Math.max(existing.familiarity, directFam)
      existing.seedSim = Math.max(existing.seedSim, directSeedSim)
      existing.fresh = Math.max(existing.fresh, directFresh)
      existing.score = Math.max(existing.score, directScore, calcScore(existing))
      existing.isSeedSong = true
    } else if (!seed.info.lookupOnly) {
      rows.set(seed.key, {
        key: seed.key,
        info: seed.info,
        familiarity: directFam,
        seedSim: directSeedSim,
        fresh: directFresh,
        match: 0,
        score: directScore,
        platforms: 1,
        order: order++,
        isSeedSong: true,
      })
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
  const seenTitle = new Set<string>()

  const take = (c: Candidate, cap: number): boolean => {
    // 同一歌名只保留一首：即便歌手不同 / 版本不同，也不在同一歌单重复出现。
    const titleKey = titleIdentityKey(c.info)
    if (!titleKey || seenTitle.has(titleKey)) return false
    const artist = artistKey(c.info.singer)
    const used = perArtist.get(artist) || 0
    if (used >= cap) return false
    songs.push(c.info)
    seenTitle.add(titleKey)
    perArtist.set(artist, used + 1)
    return true
  }

  // 新歌保底：先预留最多 DISCOVERY_QUOTA 首「口味契合的新歌」。
  // 新歌 = 不在收藏歌单、也不在高频收听池（用精确的 isSeedSong 判定，不受以歌搜歌加成干扰）。
  // 只保留曲风匹配(match>=0.5)的；宁可不足 DISCOVERY_QUOTA 首，也不塞不契合口味的歌。
  // candidates 已按分数降序，取到的是最贴合个人口味的新歌，而不是随机塞歌。
  const discoveries = candidates.filter((c) => !c.isSeedSong && c.match >= 0.5)
  for (const c of discoveries) {
    if (songs.length >= DISCOVERY_QUOTA) break
    take(c, PER_ARTIST)
  }

  // 渐进式上限(3,4,5...)而非直接跳到上限：即使候选不足，单个歌手也无法霸榜。
  for (let cap = PER_ARTIST; cap <= LIMIT && songs.length < LIMIT; cap++) {
    for (const c of candidates) {
      if (songs.length >= LIMIT) break
      take(c, cap)
    }
  }
  return songs.slice(0, LIMIT)
}

const validRec = (rec: PersonalDailyRec | null, date: string): rec is PersonalDailyRec =>
  !!rec && rec.date === date && Array.isArray(rec.songs)

const emptyRec = (date: string, batch = 1): PersonalDailyRec => ({
  date,
  songs: [],
  savedAt: 0,
  batch,
})

interface Generation {
  date: string
  scope: PersonalDailyScope
  promise: Promise<PersonalDailyRec>
}

let generating: Generation | null = null

subscribePersonalDailyInvalidation(() => {
  memory = null
  generating = null
})

export const cachedPersonalDailyRec = (): PersonalDailyRec | null =>
  validRec(memory, dateKey(Date.now())) ? memory : null

export const getPersonalDailyRec = async (force = false): Promise<PersonalDailyRec> => {
  const scope = await capturePersonalDailyScope()
  const now = Date.now()
  const date = dateKey(now)
  if (!scope) return emptyRec(date)
  if (generating?.date === date && generating.scope === scope) return generating.promise
  if (!force && validRec(memory, date)) return memory

  const current = { date, scope } as Generation
  const isCurrent = () => scope.active && generating === current && dateKey(Date.now()) === date
  generating = current
  current.promise = (async () => {
    const previous = validRec(memory, date)
      ? memory
      : await deps.getData<PersonalDailyRec>(STORAGE_KEY)
    if (!isCurrent()) return emptyRec(date)
    if (!force && validRec(previous, date)) {
      memory = previous
      return previous
    }
    const batch = force && validRec(previous, date) ? (previous.batch ?? 1) + 1 : 1
    const profile = await buildProfile(midnight(now))
    if (!isCurrent()) return emptyRec(date, batch)
    const recent = await loadRecentKeys()
    if (!isCurrent()) return emptyRec(date, batch)
    const candidates = await pullCandidates(profile, recent, batch, scope, isCurrent)
    if (!isCurrent()) return emptyRec(date, batch)
    const songs = pickSongs(candidates)

    const result = { date, songs, savedAt: Date.now(), batch }
    await persistPersonalDailyResult(isCurrent, [
      [STORAGE_KEY, result],
      [PROFILE_KEY, profile],
      [HISTORY_KEY, [...recent, ...songs.map(infoKey)].slice(-HISTORY_KEEP)],
    ])
    if (!isCurrent()) return emptyRec(date, batch)
    memory = result
    return result
  })()
    .catch(async () => {
      if (memory && validRec(memory, date)) return memory
      const stored = await deps.getData<PersonalDailyRec>(STORAGE_KEY).catch(() => null)
      if (validRec(stored, date)) {
        memory = stored
        return stored
      }
      const result = emptyRec(date)
      if (dateKey(Date.now()) === date) {
        memory = result
        await persistPersonalDailyResult(() => true, [[STORAGE_KEY, result]])
      }
      return result
    })
    .finally(() => {
      if (generating === current) generating = null
    })
  return current.promise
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
  weights: {
    familiar: FAMILIAR_WEIGHT,
    seedSim: SEED_SIM_WEIGHT,
    fresh: FRESH_WEIGHT,
    match: MATCH_WEIGHT,
    explore: EXPLORE_BONUS,
  },
} as const
