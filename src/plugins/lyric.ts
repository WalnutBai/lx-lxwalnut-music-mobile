import { useEffect, useState } from 'react'
import Lyric, { type Lines } from 'lrc-file-parser'
// import { getStore, subscribe } from '@/store'

export type Line = Lines[number]
export type Word = { text: string; startTime: number; time: number }
export type WordLines = (Word[] | null)[]

// 解析 LX 逐字歌词（<起始毫秒,持续毫秒>字符），按行聚合为与行级歌词同序的逐字数组
const parseWordLyric = (text: string): Word[][] => {
  const lineMap = new Map<number, Word[]>()
  for (const raw of text.split(/\r\n|\n/)) {
    const m = raw.match(/^\[((\d+):(\d+)(?:\.(\d+))?)\]([\s\S]*)$/)
    if (!m) continue
    const time = (parseInt(m[2]) * 60 + parseInt(m[3])) * 1000 + (m[4] ? parseInt(m[4].padEnd(3, '0').slice(0, 3)) : 0)
    const content = m[5]
    const words: Word[] = []
    const re = /<(\d+),(\d+)>([^<]*)/g
    let match: RegExpExecArray | null
    while ((match = re.exec(content))) {
      const ch = match[3]
      if (!ch.length) continue
      words.push({ text: ch, startTime: parseInt(match[1]), time: parseInt(match[2]) })
    }
    if (words.length) lineMap.set(time, words)
  }
  return [...lineMap.entries()].sort((a, b) => a[0] - b[0]).map(([, words]) => words)
}

type PlayHook = (line: number, text: string) => void
type SetLyricHook = (lines: Lines) => void
type WordSetHook = (lines: WordLines) => void

const lrcTools = {
  isInited: false,
  lrc: null as Lyric | null,
  currentLineData: { line: 0, text: '' },
  currentLines: [] as Lines,
  playHooks: [] as PlayHook[],
  setLyricHooks: [] as SetLyricHook[],
  wordText: '',
  wordLines: [] as WordLines,
  wordSetHooks: [] as WordSetHook[],
  isPlay: false,
  isShowTranslation: false,
  isShowRoma: false,
  lyricText: '',
  translationText: '' as string | null | undefined,
  romaText: '' as string | null | undefined,
  init() {
    if (this.isInited) return
    this.isInited = true
    this.lrc = new Lyric({
      onPlay: this.onPlay.bind(this),
      onSetLyric: this.onSetLyric.bind(this),
      offset: 100, // offset time(ms), default is 150 ms
    })
  },
  onPlay(line: number, text: string) {
    this.currentLineData.line = line
    // console.log(line)
    this.currentLineData.text = text
    for (const hook of this.playHooks) hook(line, text)
  },
  onSetLyric(lines: Lines) {
    this.currentLines = lines
    this.currentLineData.line = 0
    this.currentLineData.text = ''
    // 将逐字歌词按行同序对齐到行级歌词（两者同源同时间轴，排序后顺序一致）
    const parsedWordLines = this.wordText ? parseWordLyric(this.wordText) : []
    const nonNullWordLines = parsedWordLines.filter((w) => w && w.length).length
    console.log('[WORD-LYRIC] onSetLyric: wordText长度=', this.wordText.length, '解析出行数=', parsedWordLines.length, '其中有效逐字行数=', nonNullWordLines)
    this.wordLines = parsedWordLines.map((words, i) => (lines[i] ? words : null))
    for (const hook of this.playHooks) hook(-1, '')
    for (const hook of this.setLyricHooks) hook(lines)
    for (const hook of this.wordSetHooks) hook(this.wordLines)
  },
  addPlayHook(hook: PlayHook) {
    this.playHooks.push(hook)
    hook(this.currentLineData.line, this.currentLineData.text)
  },
  removePlayHook(hook: PlayHook) {
    this.playHooks.splice(this.playHooks.indexOf(hook), 1)
  },
  addSetLyricHook(hook: SetLyricHook) {
    this.setLyricHooks.push(hook)
    hook(this.currentLines)
  },
  removeSetLyricHook(hook: SetLyricHook) {
    this.setLyricHooks.splice(this.setLyricHooks.indexOf(hook), 1)
  },
  addWordSetHook(hook: WordSetHook) {
    this.wordSetHooks.push(hook)
    hook(this.wordLines)
  },
  removeWordSetHook(hook: WordSetHook) {
    this.wordSetHooks.splice(this.wordSetHooks.indexOf(hook), 1)
  },
  setLyric(wordLyric?: string) {
    const extendedLyrics = [] as string[]
    if (this.isShowTranslation && this.translationText) extendedLyrics.push(this.translationText)
    if (this.isShowRoma && this.romaText) extendedLyrics.push(this.romaText)
    this.wordText = wordLyric ?? ''
    this.lrc!.setLyric(this.lyricText, extendedLyrics)
  },
}

export const init = async () => {
  lrcTools.init()
}

export const setLyric = (lyric: string, translation?: string, romalrc?: string, wordLyric?: string) => {
  lrcTools.isPlay = false
  lrcTools.lyricText = lyric
  lrcTools.translationText = translation
  lrcTools.romaText = romalrc
  lrcTools.setLyric(wordLyric)
}
export const setPlaybackRate = (playbackRate: number) => {
  lrcTools.lrc!.setPlaybackRate(playbackRate)
}
export const toggleTranslation = (isShow: boolean) => {
  lrcTools.isShowTranslation = isShow
  if (!lrcTools.lyricText) return
  lrcTools.setLyric(lrcTools.wordText)
}
export const toggleRoma = (isShow: boolean) => {
  lrcTools.isShowRoma = isShow
  if (!lrcTools.lyricText) return
  lrcTools.setLyric(lrcTools.wordText)
}
export const play = (time: number) => {
  // console.log(time)
  lrcTools.isPlay = true
  lrcTools.lrc!.play(time)
}
export const pause = () => {
  // console.log('pause')
  lrcTools.isPlay = false
  lrcTools.lrc!.pause()
}

// on lyric play hook
export const useLrcPlay = (autoUpdate = true) => {
  const [lrcInfo, setLrcInfo] = useState(lrcTools.currentLineData)
  useEffect(() => {
    if (!autoUpdate) return
    const setLrcCallback: SetLyricHook = () => {
      setLrcInfo({ line: 0, text: '' })
    }
    const playCallback: PlayHook = (line, text) => {
      setLrcInfo({ line, text })
    }
    lrcTools.addSetLyricHook(setLrcCallback)
    lrcTools.addPlayHook(playCallback)
    setLrcInfo(lrcTools.currentLineData)
    return () => {
      lrcTools.removeSetLyricHook(setLrcCallback)
      lrcTools.removePlayHook(playCallback)
    }
  }, [autoUpdate])

  return lrcInfo
}

// on lyric set hook
export const useLrcSet = () => {
  const [lines, setLines] = useState<Lines>(lrcTools.currentLines)
  useEffect(() => {
    const callback = (lines: Lines) => {
      setLines(lines)
    }
    lrcTools.addSetLyricHook(callback)
    return () => {
      lrcTools.removeSetLyricHook(callback)
    }
  }, [])

  return lines
}

// on word-by-word lyric set hook
export const useLrcWordSet = () => {
  const [wordLines, setWordLines] = useState<WordLines>(lrcTools.wordLines)
  useEffect(() => {
    const callback = (lines: WordLines) => {
      setWordLines(lines)
    }
    lrcTools.addWordSetHook(callback)
    return () => {
      lrcTools.removeWordSetHook(callback)
    }
  }, [])

  return wordLines
}
