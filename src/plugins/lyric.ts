import { useEffect, useState } from 'react'
import Lyric, { type Lines } from 'lrc-file-parser'
import { parseWordLyric } from './lyricWord'
import { getLogFilter } from '@/utils/debugLog'

export type Line = Lines[number]
export type Word = { text: string; startTime: number; time: number }
export type WordLines = (Word[] | null)[]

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
      offset: -100,
    })
  },
  onPlay(line: number, text: string) {
    this.currentLineData.line = line
    this.currentLineData.text = text
    for (const hook of this.playHooks) hook(line, text)
  },
  onSetLyric(lines: Lines) {
    this.currentLines = lines
    this.currentLineData.line = 0
    this.currentLineData.text = ''
    const parsedWordLines = this.wordText ? parseWordLyric(this.wordText) : []
    const wordsByTime = new Map(parsedWordLines.map((entry) => [entry.time, entry.words]))
    this.wordLines = lines.map((line) => wordsByTime.get(line.time) ?? null)
    for (const hook of this.playHooks) hook(-1, '')
    for (const hook of this.setLyricHooks) hook(lines)
    for (const hook of this.wordSetHooks) hook(this.wordLines)
    if (getLogFilter('lyric')) {
      const blankLines = lines.filter(
        (line) => !line.text.trim() && line.extendedLyrics.every((lrc) => !lrc.trim())
      ).length
      console.log(
        `[歌词] 解析 | 主行=${lines.length} 空白行=${blankLines} 逐字行=${this.wordLines.filter(Boolean).length}`
      )
      console.log(
        `[歌词] 解析 前5行=${JSON.stringify(lines.slice(0, 5).map((line) => ({ time: line.time, text: line.text })))}`
      )
    }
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
    this.lrc?.setLyric(this.lyricText, extendedLyrics)
  },
}

export const getLyricDisplayInfo = () => {
  const romaIndex = lrcTools.isShowTranslation && lrcTools.translationText ? 1 : 0
  return {
    mainLineCount: lrcTools.currentLines.length,
    romanLineCount:
      lrcTools.romaText
        ?.split(/\r\n|\n|\r/)
        .filter((line) => /^\[[\d:.]+\]/.test(line) && line.replace(/^\[[\d:.]+\]/, '').trim())
        .length ?? 0,
    displayedRomanLineCount: lrcTools.currentLines.filter(
      (line) => !!line.extendedLyrics[romaIndex]
    ).length,
  }
}

export const isCurrentWordLyricForced = () => lrcTools.wordText.startsWith('[lx:force-word]')

export const init = async () => {
  lrcTools.init()
}

export const setLyric = (
  lyric: string,
  translation?: string,
  romalrc?: string,
  wordLyric?: string
) => {
  lrcTools.isPlay = false
  lrcTools.lyricText = lyric
  lrcTools.translationText = translation
  lrcTools.romaText = romalrc
  lrcTools.setLyric(wordLyric)
  if (getLogFilter('lyric')) {
    console.log(
      `[歌词] 设置 | 主歌词字符=${lyric.length} 翻译=${translation ? '有' : '无'} 罗马音=${romalrc ? '有' : '无'} 逐字=${wordLyric ? '有' : '无'}`
    )
    console.log(`[歌词] 设置 lyric:\n${lyric || '(空)'}`)
  }
}
export const setPlaybackRate = (playbackRate: number) => {
  lrcTools.lrc?.setPlaybackRate(playbackRate)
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
  lrcTools.isPlay = true
  lrcTools.lrc?.play(time)
}
export const pause = () => {
  lrcTools.isPlay = false
  lrcTools.lrc?.pause()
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
