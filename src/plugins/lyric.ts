import { useEffect, useState } from 'react'
import Lyric, { type Lines } from 'lrc-file-parser'
import { parseWordLyric } from './lyricWord'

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
      // 负值 = 延后切行。原 +100（提前）叠加音频输出延迟后实测歌词超前约 207ms，
      // 用户复现实测 drift 恒定 207ms（LYRDIAG 日志），校准为 -100 对准演唱瞬间。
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
    // ⚠️ 逐字行必须按「行时间」与主歌词配对，绝不能按数组下标（2026-09-25 实锤的 wy 逐字全错位 bug）：
    // wy 的 yrc 解析（utils/musicSdk/wy/lyric.js parse）把 yrc 头部元数据行（作词/作曲等）
    // 拼进了主歌词 info.lyric，但 info.lxlyric 不含这些行 → 主歌词行数 > 逐字行数，
    // 旧的下标配对从第一行起整体错位：每行拿到的是别的行的词，
    // LyricWord 的 totalCharCount === text.length 恒 false → 全部降级：
    // 歌词页走 LineWord 线性扫（看着像逐字）、迷你条走静态不扫，两个界面表现不一致。
    // 行时间两边同源（wy 解析里 lrc 行与 lx 行用同一 startMsTime 生成；parseWordLyric 的
    // parseTime 也已对齐 lrc-file-parser 的小数位口径），按时间配对恒准。
    const parsedWordLines = this.wordText ? parseWordLyric(this.wordText) : []
    const wordsByTime = new Map(parsedWordLines.map((entry) => [entry.time, entry.words]))
    this.wordLines = lines.map((line) => wordsByTime.get(line.time) ?? null)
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
