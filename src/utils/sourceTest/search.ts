import musicSdk from '@/utils/musicSdk'
import { sourceTestLog } from '@/utils/log'
import { minScoreFor, parseKeyword, pickSinger, pickTitle, scoreSong } from './matchSong'

export const SEARCH_TIMEOUT_ERROR = '__SEARCH_TIMEOUT__'

const SEARCH_TIMEOUT_MS = 10 * 1000

const SEARCH_LIMIT = 20

const withTimeout = async <T>(task: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(SEARCH_TIMEOUT_ERROR)), ms)
  })
  try {
    return await Promise.race([task, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export interface MatchedSong {
  item: any
  score: number
  label: string
}

export const searchSongForTest = async (
  sourceId: string,
  keyword: string,
  sourceTag: string
): Promise<MatchedSong> => {
  const sdk = (musicSdk as any)[sourceId]
  if (!sdk?.musicSearch) throw new Error('该平台不支持搜索接口')

  const parsed = parseKeyword(keyword)
  const terms = Array.from(new Set([(keyword || '').trim(), parsed.name].filter((term) => !!term)))

  const threshold = minScoreFor(parsed)
  const near: string[] = []
  let seen = 0

  for (const term of terms) {
    const response: any = await withTimeout(
      sdk.musicSearch.search(term, 1, SEARCH_LIMIT),
      SEARCH_TIMEOUT_MS
    )
    const list: any[] = response?.list ?? []
    seen += list.length
    sourceTestLog.info(`[${sourceTag}] search_term="${term}" returned=${list.length}`)

    let best: MatchedSong | null = null
    for (const item of list) {
      const scored = scoreSong(item, parsed)
      if (!best || scored.score > best.score)
        best = { item, score: scored.score, label: scored.label }
    }

    if (best && best.score >= threshold) {
      sourceTestLog.info(
        `[${sourceTag}] 选中：${pickTitle(best.item)} - ${pickSinger(best.item)}（匹配度: ${best.label}，${best.score} 分）`
      )
      return best
    }

    if (near.length < 3) {
      list.slice(0, 3).forEach((item) => {
        near.push(`${pickTitle(item)} - ${pickSinger(item)}（${scoreSong(item, parsed).label}）`)
      })
    }
  }

  const where = near.length ? `最相似：${near.join(' / ')}` : '返回集里没有沾边的歌'
  throw new Error(
    `未找到与关键词匹配的歌曲（搜了 ${terms.length} 个词 / 共 ${seen} 条；` +
      `要求：${parsed.singer ? '歌名+歌手相符' : '歌名相符'}；${where}）`
  )
}
