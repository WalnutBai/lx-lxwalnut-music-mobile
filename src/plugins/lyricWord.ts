export const FORCE_WORD_LYRIC_TAG = '[lx:force-word]'

export type ParsedWord = { text: string; startTime: number; time: number }

const absoluteTimeTag = /<(\d{1,3}):([0-5]\d)(?:\.(\d{1,3}))?>/g
const lineTimeTag = /^\[(\d+):(\d+)(?:\.(\d+))?\]/

// ⚠️ 毫秒小数位必须与 lrc-file-parser 的主歌词行解析完全同口径：
// 它对 [mm:ss.xxx] 的小数部分直接 parseInt、不补零（[00:53.62] → 62ms，
// 见 lrc-file-parser.esm.js:213 `parseInt(timeArr[3] || '0')`）。
// 这里曾用 padEnd(3,'0') 补齐（62 → 620ms），一旦按行时间配对逐字数据就会错位。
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

export interface ParsedWordLine {
  /** 该逐字行的行首时间（ms），与主歌词 lines[].time 同口径，供按时间配对用 */
  time: number
  words: ParsedWord[]
}

export const parseWordLyric = (text: string): ParsedWordLine[] => {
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
  // ⚠️ 必须把行时间一并返回：wy 的 yrc 解析会把头部元数据行（作词/作曲）拼进主歌词、
  // 但逐字文件没有这些行，主歌词与逐字文件的行数不同，按下标配对必然整体错位
  // （2026-09-25 实锤：wy 歌曲每行 totalCharCount 与 text.length 全部对不上）。
  return [...lineMap.entries()].sort((a, b) => a[0] - b[0]).map(([time, words]) => ({ time, words }))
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
