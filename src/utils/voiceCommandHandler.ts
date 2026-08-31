export type VoiceCommandType =
  | 'play'
  | 'search_song'
  | 'play_next'
  | 'play_prev'
  | 'stop'
  | 'resume'
  | 'set_volume'
  | 'play_online'
  | 'play_index'
  | 'playlist_play'
  | 'playlist_search'
  | 'online_playlist_play'
  | 'daily_recommend'
  | 'guess_recommend'
  | 'unknown'

const PLATFORM_MAP: Record<string, string> = {
  网易云: 'wy',
  网易: 'wy',
  QQ: 'tx',
  腾讯: 'tx',
  酷狗: 'kg',
  酷我: 'kw',
  咪咕: 'mg',
}
const PLATFORM_PREFIXES = Object.keys(PLATFORM_MAP)

/** 平台+歌单前缀（如 "QQ歌单"、"网易歌单"）→ 平台 key */
const PLATFORM_PLAYLIST_MAP: Record<string, string> = {
  QQ歌单: 'tx',
  腾讯歌单: 'tx',
  网易歌单: 'wy',
  网易云歌单: 'wy',
  酷狗歌单: 'kg',
  酷我歌单: 'kw',
  咪咕歌单: 'mg',
}

export interface VoiceCommand {
  type: VoiceCommandType
  query: string
  raw: string
  volume?: number
  platform?: string
  index?: number
}

function cleanQuery(text: string): string {
  const prefixes = ['我要听', '我想听', '点歌', '听', '搜']
  let q = text.trim()
  for (const p of prefixes) {
    if (q.startsWith(p)) {
      q = q.slice(p.length).trim()
      break
    }
  }
  q = q.replace(/的/g, '-')
  return q
}

function parseChsNumber(text: string): number {
  const n = parseInt(text, 10)
  if (!isNaN(n)) return n

  const digits: Record<string, number> = {
    零: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  }
  const multipliers: Record<string, number> = {
    十: 10,
    百: 100,
    千: 1000,
    万: 10000,
  }

  let result = 0
  let current = 0

  for (const ch of text) {
    if (ch in digits) {
      current = digits[ch]
    } else if (ch in multipliers) {
      const mult = multipliers[ch]
      if (current === 0) current = 1
      result += current * mult
      current = 0
    } else {
      return -1
    }
  }

  result += current
  return result || -1
}

export function parseVoiceCommand(raw: string): VoiceCommand {
  const trimmed = raw.trim()
  let text = trimmed

  // 去掉「小爱同学」「小爱」唤醒前缀，使唤醒词后紧跟的指令（如暂停/下一首）能被识别
  text = text
    .replace(/^小爱同学/, '')
    .replace(/^小爱/, '')
    .trim()

  // ── 必须先匹配平台+歌单前缀（如 "QQ歌单"），再匹配单平台前缀（如 "QQ"）──
  // 否则 "QQ歌单测试" 会被 "QQ" 吃掉，剩下 "歌单测试" 无法匹配。
  for (const [prefix, plat] of Object.entries(PLATFORM_PLAYLIST_MAP)) {
    if (text.startsWith(prefix)) {
      const query = text.slice(prefix.length).trim()
      if (query) return { type: 'online_playlist_play', query, raw, platform: plat }
    }
  }

  let platform = ''

  for (const prefix of PLATFORM_PREFIXES) {
    if (text.startsWith(prefix)) {
      platform = PLATFORM_MAP[prefix]
      text = text.slice(prefix.length).trim()
      break
    }
  }

  // 听/切换 第N首 / 第N首（支持中文数字和阿拉伯数字）
  const indexMatch = text.match(/^(?:听|切换)?第([零一二两三四五六七八九十百千万\d]+)首$/)
  if (indexMatch) {
    const idx = parseChsNumber(indexMatch[1]) - 1
    if (idx >= 0) {
      return { type: 'play_index', query: '', raw, index: idx, platform: platform || undefined }
    }
  }

  // 下一首 / 上一首
  if (/^下一首$/.test(text))
    return { type: 'play_next', query: '', raw, platform: platform || undefined }
  if (/^上一首$/.test(text))
    return { type: 'play_prev', query: '', raw, platform: platform || undefined }

  // 暂停 / 停止
  if (/^(暂停|停止)$/.test(text))
    return { type: 'stop', query: '', raw, platform: platform || undefined }

  // 继续 / 恢复 / 播放
  if (/^(继续|恢复|播放|继续播放|恢复播放)$/.test(text))
    return { type: 'resume', query: '', raw, platform: platform || undefined }

  // ── 播放本地列表 / 播放本地歌单 + 名称 ──
  const localListMatch = text.match(/^播放本地(?:列表|歌单)(.+)$/)
  if (localListMatch) {
    const query = localListMatch[1].trim()
    if (query) return { type: 'playlist_play', query, raw, platform: platform || undefined }
  }

  // ── 在线搜索歌单 + 关键词（原 "在线歌单" 更名）──
  const listSearchMatch = text.match(/^在线搜索歌单(.+)$/)
  if (listSearchMatch) {
    const query = listSearchMatch[1].trim()
    if (query) return { type: 'playlist_search', query, raw, platform: platform || undefined }
  }

  // ── 平台每日推荐（兼容 听/播放 前缀） ──
  const dailyRecMatch = text.match(/^(?:听|播放)(QQ|腾讯|网易|网易云|酷狗)每日推荐$/)
  if (dailyRecMatch) {
    const name = dailyRecMatch[1]
    const plat = PLATFORM_MAP[name] || (name === '网易云' || name === '网易' ? 'wy' : '')
    if (plat) return { type: 'daily_recommend', query: '', raw, platform: plat }
  }

  // ── 平台猜你喜欢（当前仅 QQ） ──
  const guessMatch = text.match(/^(?:听|播放)(QQ|腾讯)猜你喜欢$/)
  if (guessMatch) {
    return { type: 'guess_recommend', query: '', raw, platform: 'tx' }
  }

  // 原有指令：点歌/我要听/我想听
  if (/^点歌/.test(text)) {
    const after = text.slice(2).trim()
    return { type: 'play', query: cleanQuery(after), raw, platform: platform || undefined }
  }

  if (/^我要听/.test(text)) {
    const after = text.slice(3).trim()
    return { type: 'play', query: cleanQuery(after), raw, platform: platform || undefined }
  }

  if (/^我想听/.test(text)) {
    const after = text.slice(3).trim()
    return { type: 'play', query: cleanQuery(after), raw, platform: platform || undefined }
  }

  // 播放 + 歌名（与点歌/我要听/我想听等同；单独「播放」已在前面匹配为 resume）
  if (/^播放/.test(text)) {
    const after = text.slice(2).trim()
    if (after)
      return { type: 'play', query: cleanQuery(after), raw, platform: platform || undefined }
  }

  // ── 搜索歌曲XXX / 搜索XXX：全部搜索结果加入队列（替换原队列），立即推第一首，可说「第X首」换曲 ──
  const searchSongMatch = text.match(/^搜索(?:歌曲)?(.+)$/)
  if (searchSongMatch) {
    const after = searchSongMatch[1].trim()
    if (after)
      return { type: 'search_song', query: cleanQuery(after), raw, platform: platform || undefined }
  }

  // 平台点歌仅支持「点歌」后缀（不再支持「搜」「听」，避免与「搜索歌曲」混淆）
  const volumeMatch = text.match(/^音量\s*(\d+)$/)
  if (volumeMatch) {
    return { type: 'set_volume', query: '', raw, volume: parseInt(volumeMatch[1], 10) }
  }

  return { type: 'unknown', query: '', raw }
}
