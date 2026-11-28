const FORCE_WORD_LYRIC_TAG = '[lx:force-word]'

type ParsedWord = { text: string; startTime: number; time: number }

const absoluteTimeTag = /<(\d{1,3}):([0-5]\d)(?:\.(\d{1,3}))?>/g
const lineTimeTag = /^\[(\d+):(\d+)(?:\.(\d+))?\]/

const parseTime = (minutes: string, seconds: string, fraction = '') =>
  (Number(minutes) * 60 + Number(seconds)) * 1000 + Number(fraction || '0')

const formatTime = (time: number) => {
  const minutes = Math.floor(time / 60_000)
    .toString()
    .padStart(2, '0')
  const seconds = Math.floor((time % 60_000) / 1000)
    .toString()
    .padStart(2, '0')
  const milliseconds = Math.floor(time % 1000)
    .toString()
    .padStart(3, '0')
  return `${minutes}:${seconds}.${milliseconds}`
}

interface ParsedWordLine {
  time: number
  words: ParsedWord[]
}

const QRC_LINE = /^\[(\d+),(\d+)\](.*)$/
const A2_LINE = /^\[([\d:.]+)\]\s*<[\d:.]+>/
const INLINE_LINE = /^\[([\d:.]+)\](.*)$/

const parseTimestampMs = (raw: string): number => {
  const [minutePart, secondPart = '0'] = raw.split(':')
  const [second, fraction = '0'] = secondPart.split('.')
  return parseTime(minutePart, second, fraction)
}

interface RawWordToken {
  text: string
  start: number
  duration: number
}

const parsePostfixTokens = (body: string): RawWordToken[] => {
  const tokens: RawWordToken[] = []
  const re = /([^()]+?)\((\d+),(\d+)(?:,\d+)?\)/g
  let matched: RegExpExecArray | null
  while ((matched = re.exec(body)) !== null) {
    tokens.push({ text: matched[1], start: Number(matched[2]), duration: Number(matched[3]) })
  }
  return tokens
}

const toCanonicalLine = (lineStart: number, tokens: RawWordToken[]): string => {
  const isAbsolute = lineStart > 0 && tokens[0].start >= lineStart
  return `[${formatTime(lineStart)}]${tokens
    .map(
      (t) => `<${isAbsolute ? Math.max(0, t.start - lineStart) : t.start},${t.duration}>${t.text}`
    )
    .join('')}`
}

const normalizeQrcLine = (line: string): string | null => {
  const matched = line.match(QRC_LINE)
  if (!matched) return null

  const lineStart = Number(matched[1])
  const body = matched[3]
  let tokens: RawWordToken[]

  if (body.startsWith('(')) {
    tokens = []
    const re = /\((\d+),(\d+)(?:,\d+)?\)([^()]*)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(body)) !== null) {
      if (!m[3]) continue
      tokens.push({ text: m[3], start: Number(m[1]), duration: Number(m[2]) })
    }
  } else {
    tokens = parsePostfixTokens(body)
  }

  if (!tokens.length) return null
  return toCanonicalLine(lineStart, tokens)
}

const normalizeA2Line = (line: string): string | null => {
  if (!A2_LINE.test(line)) return null

  const matched = line.match(/^\[([\d:.]+)\](.*)$/)
  if (!matched) return null

  const lineStart = parseTimestampMs(matched[1])
  const body = matched[2]
  const tags = [...body.matchAll(/<([\d:.]+)>/g)]
  if (!tags.length) return null

  const tokens: { text: string; start: number }[] = []
  tags.forEach((tag, i) => {
    const textStart = (tag.index ?? 0) + tag[0].length
    const textEnd = tags[i + 1]?.index ?? body.length
    const text = body.slice(textStart, textEnd)
    if (!text) return
    tokens.push({ text, start: parseTimestampMs(tag[1]) })
  })
  if (!tokens.length) return null

  return `[${formatTime(lineStart)}]${tokens
    .map((token, i) => {
      const next = tokens[i + 1]
      const prev = tokens[i - 1]
      const duration = next
        ? Math.max(1, next.start - token.start)
        : prev
          ? Math.max(1, token.start - prev.start)
          : 500
      return `<${Math.max(0, token.start - lineStart)},${duration}>${token.text}`
    })
    .join('')}`
}

const normalizeInlineWordLine = (line: string): string | null => {
  if (line.includes('<')) return null
  if (!INLINE_LINE.test(line)) return null
  const matched = line.match(INLINE_LINE)
  if (!matched) return null

  const lineStart = parseTimestampMs(matched[1])
  const body = matched[2]
  const tokens = parsePostfixTokens(body)
  if (tokens.length < 2) return null
  const stripped = body.replace(/\(\d+,\d+(?:,\d+)?\)/g, '').trim()
  if (
    stripped !==
    tokens
      .map((t) => t.text)
      .join('')
      .trim()
  )
    return null

  return toCanonicalLine(lineStart, tokens)
}

const normalizeWordLyricLine = (line: string): string =>
  normalizeQrcLine(line) ?? normalizeA2Line(line) ?? normalizeInlineWordLine(line) ?? line

export const parseWordLyric = (text: string): ParsedWordLine[] => {
  const lineMap = new Map<number, ParsedWord[]>()
  for (const rawLine of text.split(/\r\n|\n/)) {
    const raw = normalizeWordLyricLine(rawLine)
    const match = raw.match(lineTimeTag)
    if (!match) continue
    const lineTime = parseTime(match[1], match[2], match[3])
    const content = raw.slice(match[0].length)
    const words: ParsedWord[] = []
    const wordTimeTag = /<(\d+),(\d+)>([^<]*)/g
    let wordMatch: RegExpExecArray | null
    while ((wordMatch = wordTimeTag.exec(content))) {
      if (!wordMatch[3]) continue
      words.push({
        text: wordMatch[3],
        startTime: Number(wordMatch[1]),
        time: Number(wordMatch[2]),
      })
    }
    if (words.length) lineMap.set(lineTime, words)
  }
  return [...lineMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([time, words]) => ({ time, words }))
}

interface AbsoluteToken {
  line: number
  start: number
  text: string
  duration?: number
}

interface ConvertedAbsoluteWordLyric {
  lyric: string
  tlyric?: string
  lxlyric: string
}

interface TimedLine {
  start: number
  text: string
}

export const convertAbsoluteWordLyric = (rawLyric: string): ConvertedAbsoluteWordLyric | null => {
  const tokens: AbsoluteToken[] = []
  const timedLines: TimedLine[] = []
  const sourceLines = rawLyric.replace(/\r/g, '').split('\n')
  sourceLines.forEach((line, lineIndex) => {
    const lineMatch = line.match(lineTimeTag)
    const content = lineMatch ? line.slice(lineMatch[0].length) : line
    const matches = [...content.matchAll(absoluteTimeTag)]
    if (!matches.length) {
      if (lineMatch && content.trim()) {
        timedLines.push({
          start: parseTime(lineMatch[1], lineMatch[2], lineMatch[3]),
          text: content.trim(),
        })
      }
      return
    }
    matches.forEach((match, index) => {
      const textStart = (match.index ?? 0) + match[0].length
      const textEnd = matches[index + 1]?.index ?? content.length
      tokens.push({
        line: lineIndex,
        start: parseTime(match[1], match[2], match[3]),
        text: content.slice(textStart, textEnd),
      })
    })
  })

  const words = tokens
    .map((token, index) => ({
      ...token,
      duration: Math.max(1, (tokens[index + 1]?.start ?? token.start + 500) - token.start),
    }))
    .filter((token) => token.text.length > 0)
  if (!words.length) return null

  const wordsByLine = new Map<number, AbsoluteToken[]>()
  for (const word of words) {
    const lineWords = wordsByLine.get(word.line)
    if (lineWords) lineWords.push(word)
    else wordsByLine.set(word.line, [word])
  }

  const lyricLines: string[] = []
  const wordLines: string[] = []
  const mainTextByTime = new Map<number, string>()
  for (const lineWords of wordsByLine.values()) {
    const lineStart = lineWords[0].start
    const lineText = lineWords.map((word) => word.text).join('')
    mainTextByTime.set(lineStart, lineText.trim())
    lyricLines.push(`[${formatTime(lineStart)}]${lineText}`)
    wordLines.push(
      `[${formatTime(lineStart)}]${lineWords
        .map((word) => `<${word.start - lineStart},${word.duration}>${word.text}`)
        .join('')}`
    )
  }

  const translationLines = timedLines
    .filter((line) => mainTextByTime.get(line.start) !== line.text)
    .map((line) => `[${formatTime(line.start)}]${line.text}`)
  return {
    lyric: lyricLines.join('\n'),
    ...(translationLines.length ? { tlyric: translationLines.join('\n') } : {}),
    lxlyric: `${FORCE_WORD_LYRIC_TAG}\n${wordLines.join('\n')}`,
  }
}
