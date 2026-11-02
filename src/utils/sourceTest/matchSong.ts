interface ParsedKeyword {
  name: string
  singer: string
}

export const MIN_SCORE_WITH_SINGER = 65
export const MIN_SCORE_NAME_ONLY = 40

export const parseKeyword = (keyword: string): ParsedKeyword => {
  const raw = (keyword || '').trim()
  const index = raw.indexOf(' - ')
  if (index <= 0) return { name: raw, singer: '' }
  const name = raw.slice(0, index).trim()
  const singer = raw.slice(index + 3).trim()
  return name ? { name, singer } : { name: raw, singer: '' }
}

const PUNCTUATION = /[\s'.,，&"“”'、()（）`~\-<>|/[\]{}!！:：·#]+/g

export const normalizeText = (text: unknown): string => {
  if (typeof text !== 'string') return ''
  return text.replace(PUNCTUATION, '').toLowerCase()
}

const SINGER_SEPARATOR = /[、&;；/|,，]/

const splitSingers = (singer: string): string[] =>
  singer
    .split(SINGER_SEPARATOR)
    .map((item) => normalizeText(item))
    .filter(Boolean)

export const pickTitle = (item: any): string =>
  item?.name || item?.songName || item?.title || item?.filename || ''

export const pickSinger = (item: any): string => {
  const singer = item?.singer ?? item?.artist ?? item?.artistName ?? item?.artists
  if (Array.isArray(singer))
    return singer
      .map((one: any) => one?.name ?? one)
      .filter(Boolean)
      .join('、')
  return typeof singer === 'string' ? singer : ''
}

interface SongScore {
  score: number
  label: string
}

export const scoreSong = (item: any, parsed: ParsedKeyword): SongScore => {
  const title = normalizeText(pickTitle(item))
  const name = normalizeText(parsed.name)
  if (!title || !name) return { score: 0, label: '歌名不符' }

  const nameExact = title === name
  const nameIncludes = title.includes(name) || name.includes(title)
  if (!nameExact && !nameIncludes) return { score: 0, label: '歌名不符' }

  let score = nameExact ? 60 : 40
  let label = '歌名'

  if (parsed.singer) {
    const wanted = splitSingers(parsed.singer)
    const got = splitSingers(pickSinger(item))
    const fullHit =
      wanted.length > 0 &&
      wanted.every((one) => got.some((other) => other.includes(one) || one.includes(other)))
    const anyHit = wanted.some((one) =>
      got.some((other) => other.includes(one) || one.includes(other))
    )
    if (fullHit) {
      score += 40
      label = '歌名+歌手'
    } else if (anyHit) {
      score += 25
      label = '歌名+部分歌手'
    } else {
      return { score: 0, label: '歌手不符' }
    }
  }

  return { score, label }
}

export const minScoreFor = (parsed: ParsedKeyword): number =>
  parsed.singer ? MIN_SCORE_WITH_SINGER : MIN_SCORE_NAME_ONLY
