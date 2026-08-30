export const FORCE_WORD_LYRIC_TAG = '[lx:force-word]'

export type ParsedWord = { text: string; startTime: number; time: number }

const absoluteTimeTag = /<(\d{1,3}):([0-5]\d)(?:\.(\d{1,3}))?>/g
const lineTimeTag = /^\[(\d+):(\d+)(?:\.(\d+))?\]/

const parseTime = (minutes: string, seconds: string, fraction = '') =>
  (Number(minutes) * 60 + Number(seconds)) * 1000 + Number(fraction.padEnd(3, '0').slice(0, 3) || 0)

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

export const parseWordLyric = (text: string): ParsedWord[][] => {
  const lineMap = new Map<number, ParsedWord[]>()
  for (const raw of text.split(/\r\n|\n/)) {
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
  return [...lineMap.entries()].sort((a, b) => a[0] - b[0]).map(([, words]) => words)
}

interface AbsoluteToken {
  line: number
  start: number
  text: string
  duration?: number
}

export interface ConvertedAbsoluteWordLyric {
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
