import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Animated,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type TextLayoutEventData,
  type TextStyle,
} from 'react-native'
import Text from '@/components/common/Text'
import { lyricAnimDriver } from './LyricAnimDriver'
import SkiaWordLine from './SkiaWordLine'
import { type Word } from '@/plugins/lyric'
import { useSettingValue } from '@/store/setting/hook'
import { useIsPlay } from '@/store/player/hook'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'

interface LyricWordProps {
  text: string
  words: Word[] | null
  lineTime: number
  unplayedColor: string
  playedColor: string
  size: number
  textAlign: 'left' | 'center' | 'right' | undefined
  fontWeight?: string
  lineHeight?: number
  numberOfLines?: number
  isActive?: boolean
  total?: number
  scrollWhenOverflow?: boolean
  rowLabel?: string
}

interface LineWordProps extends LyricWordProps {
  total: number
  clipMode?: boolean
}
const LineWord = memo(
  ({
    text,
    lineTime,
    total,
    unplayedColor,
    playedColor,
    size,
    textAlign,
    fontWeight = '400',
    lineHeight,
    isActive = false,
    clipMode = false,
    rowLabel = '',
  }: LineWordProps) => {
    const topRef = useRef<View>(null)
    const entryIdRef = useRef(`${lineTime}-${Math.random().toString(36).slice(2, 8)}`)
    const [textWidth, setTextWidth] = useState(0)
    const debugOverlay = !!useSettingValue('player.debugLyricOverlay')

    const containerAlign =
      textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start'

    const handleTextLayout = useCallback((e: LayoutChangeEvent) => {
      const w = e.nativeEvent.layout.width
      if (w <= 0) return
      lyricAnimDriver.updateLayout(entryIdRef.current, w, 0)
      setTextWidth((prev) => (Math.abs(prev - w) > 0.5 ? w : prev))
    }, [])

    useEffect(() => {
      setTextWidth(0)
    }, [text, fontWeight])

    useEffect(() => {
      if (!isActive) {
        topRef.current?.setNativeProps({ style: { width: 0, left: 0 } })
        return
      }
      lyricAnimDriver.register(entryIdRef.current, topRef, lineTime, total)
      if (textWidth > 0) {
        lyricAnimDriver.updateLayout(entryIdRef.current, textWidth, 0)
      }
      return () => {
        lyricAnimDriver.unregister(entryIdRef.current)
      }
    }, [isActive, lineTime, total])

    useEffect(() => {
      lyricAnimDriver.updateParams(entryIdRef.current, lineTime, total)
    }, [lineTime, total])

    const sharedStyle: TextStyle = {
      textAlign,
      fontWeight: fontWeight as TextStyle['fontWeight'],
      lineHeight,
    }

    return (
      <View style={{ position: 'relative', alignSelf: containerAlign }}>
        {debugOverlay && textWidth > 0 && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: textWidth,
              backgroundColor: 'rgba(255,0,0,0.30)',
            }}
          />
        )}
        <Text
          size={size}
          color={unplayedColor}
          style={sharedStyle}
          textBreakStrategy="simple"
          onLayout={handleTextLayout}
        >
          {text}
        </Text>
        <View
          ref={topRef}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: 0,
            overflow: 'hidden',
            backgroundColor: debugOverlay ? 'rgba(0,255,0,0.30)' : undefined,
          }}
        >
          <Text
            size={size}
            color={playedColor}
            style={[sharedStyle, { width: textWidth > 0 ? textWidth : 99999 }]}
            textBreakStrategy="simple"
          >
            {text}
          </Text>
        </View>
      </View>
    )
  }
)

interface TextLine {
  text: string
  start: number
  end: number
  width?: number
}

interface LineRange {
  lineStartTime: number
  total: number
}

const measurementCache = new Map<string, TextLine[]>()

const StaticLyricWord = memo(function StaticLyricWord({
  text,
  size,
  textAlign,
  fontWeight,
  lineHeight,
  color,
}: {
  text: string
  size: number
  textAlign?: TextStyle['textAlign']
  fontWeight: TextStyle['fontWeight']
  lineHeight?: number
  color: string
}) {
  return (
    <Text
      size={size}
      color={color}
      style={{ textAlign, fontWeight, lineHeight }}
      textBreakStrategy="simple"
    >
      {text}
    </Text>
  )
})

const MeasuredLyricWord = ({
  text,
  words,
  lineTime,
  unplayedColor,
  playedColor,
  size,
  textAlign,
  fontWeight = '400',
  lineHeight,
  numberOfLines,
  isActive = false,
  total,
  scrollWhenOverflow = false,
  rowLabel = '',
}: LyricWordProps) => {
  const [boxWidth, setBoxWidth] = useState(0)
  const [textLines, setTextLines] = useState<TextLine[]>([])
  const [measured, setMeasured] = useState(false)
  const [textWidth, setTextWidth] = useState(0)
  const scrollX = useRef(new Animated.Value(0)).current
  const measureTextRef = useRef('')
  const usedPlayedColor = isActive ? playedColor : unplayedColor
  const isPlay = useIsPlay()

  const handleWrapLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const w = Math.round(nativeEvent.layout.width)
    setBoxWidth((prev) => (prev !== w ? w : prev))
  }, [])

  useLayoutEffect(() => {
    if (numberOfLines === 1) return
    if (scrollWhenOverflow) {
      setTextLines([{ text, start: 0, end: text.length }])
      setMeasured(true)
      measureTextRef.current = text
      setTextWidth(0)
      return
    }
    if (boxWidth > 0) {
      const cached = measurementCache.get(`${text}:${size}:${fontWeight}:${boxWidth}`)
      if (cached) {
        setTextLines(cached)
        setMeasured(true)
        measureTextRef.current = text
        return
      }
    }
    setTextLines([])
    setMeasured(false)
    measureTextRef.current = ''
  }, [text, size, fontWeight, boxWidth, numberOfLines])

  const handleTextLayout = (e: NativeSyntheticEvent<TextLayoutEventData>) => {
    if (measureTextRef.current === text) return
    let cursor = 0
    const lines = e.nativeEvent.lines.map((line) => {
      const t = line.text
      const start = cursor
      cursor += t.length
      return { text: t.replace(/\s+$/, ''), start, end: cursor, width: line.width }
    })
    if (lines.length === 0) return
    if (scrollWhenOverflow) setTextWidth(lines[0]?.width ?? 0)
    if (cursor !== text.length) return
    if (boxWidth > 0) measurementCache.set(`${text}:${size}:${fontWeight}:${boxWidth}`, lines)
    setTextLines(lines)
    setMeasured(true)
    measureTextRef.current = text
  }

  const handleScrollWidthLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w <= 0) return
    setTextWidth((prev) => (Math.abs(prev - w) > 0.5 ? w : prev))
  }, [])

  const wordRanges = useMemo(() => {
    let pos = 0
    return (words || []).map((w) => {
      const start = pos
      pos += w.text.length
      return { start, end: pos, word: w }
    })
  }, [words])

  const totalCharCount = wordRanges.length ? wordRanges[wordRanges.length - 1].end : 0
  const isWordsForThisText = totalCharCount > 0 && totalCharCount === text.length
  const wholeTotal = words?.length
    ? words[words.length - 1].startTime + words[words.length - 1].time
    : 4000

  const charStartMs = useMemo(() => {
    if (!isWordsForThisText || !words?.length) return null
    const arr: number[] = []
    for (const w of words) {
      const len = w.text.length
      for (let i = 0; i < len; i++) arr.push(w.startTime + (i / len) * w.time)
    }
    return arr
  }, [words, isWordsForThisText])

  const skiaLines = useMemo(() => {
    if (!charStartMs) return null
    return textLines.map((line) => {
      const chars = charStartMs
        .slice(line.start, line.start + line.text.length)
        .map((t) => t + lineTime)
      let lineEnd = 0
      for (const r of wordRanges) {
        if (r.start >= line.start && r.start < line.end) {
          lineEnd = Math.max(lineEnd, r.word.startTime + r.word.time)
        }
      }
      return { chars, lineEnd: lineEnd + lineTime }
    })
  }, [textLines, wordRanges, charStartMs, lineTime])

  useEffect(() => {
    if (!scrollWhenOverflow || !isActive || !isPlay) return
    if (boxWidth <= 0 || textWidth <= boxWidth) {
      scrollX.setValue(0)
      return
    }
    const clock = () =>
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now()
    const distance = textWidth - boxWidth
    const fitFrac = Math.min(0.98, boxWidth / textWidth)
    const lineTotal = total ?? wholeTotal ?? 4000
    let raf = 0
    let syncStoreMs = -1
    let syncClockAt = 0
    const tick = () => {
      const storeMs = playerState.progress.nowPlayTime * 1000
      const playing = playerState.isPlay
      const rate = settingState.setting['player.playbackRate'] || 1
      if (syncStoreMs !== storeMs || !playing) {
        syncStoreMs = storeMs
        syncClockAt = clock()
      }
      const currentMs = playing ? storeMs + (clock() - syncClockAt) * rate : storeMs
      const relMs = currentMs - lineTime
      const SCROLL_AHEAD_MS = 200
      const scrollStartMs = fitFrac * lineTotal
      const scrollEndMs = lineTotal - SCROLL_AHEAD_MS
      const sp =
        fitFrac >= 1
          ? 0
          : Math.max(
              0,
              Math.min(1, (relMs - scrollStartMs) / Math.max(1, scrollEndMs - scrollStartMs))
            )
      scrollX.setValue(-distance * sp)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
    }
  }, [scrollWhenOverflow, isActive, textWidth, boxWidth, lineTime, total, isPlay])

  const lineRanges = useMemo<LineRange[]>(() => {
    if (!textLines.length) return []
    if (isWordsForThisText) {
      return textLines.map((line) => {
        const lineWords = wordRanges
          .filter((r) => r.start >= line.start && r.start < line.end)
          .map((r) => r.word)
        const startTime = lineWords[0]?.startTime ?? 0
        const total = lineWords.length
          ? lineWords[lineWords.length - 1].startTime +
            lineWords[lineWords.length - 1].time -
            startTime
          : 0
        return { lineStartTime: startTime, total: total > 0 ? total : 4000 }
      })
    }
    if (words != null && words.length > 0) {
      const totalDuration = total ?? wholeTotal ?? 4000
      const totalLen = textLines.reduce((s, l) => s + l.text.length, 0) || 1
      let acc = 0
      return textLines.map((line) => {
        const ratio = line.text.length / totalLen
        const lineTotal = totalDuration * ratio
        const lineStartTime = acc
        acc += lineTotal
        return { lineStartTime, total: lineTotal }
      })
    }
    const totalDuration = total ?? wholeTotal ?? 4000
    const lineCount = textLines.length
    return textLines.map((_, i) => ({
      lineStartTime: (totalDuration / lineCount) * i,
      total: totalDuration / lineCount,
    }))
  }, [textLines, wordRanges, isWordsForThisText, total, wholeTotal, words])

  const sharedStyle: TextStyle = {
    textAlign,
    fontWeight: fontWeight as TextStyle['fontWeight'],
    lineHeight,
  }

  const scrollJustify: 'flex-start' | 'center' | 'flex-end' =
    textWidth > 0 && !(boxWidth > 0 && textWidth > boxWidth)
      ? textAlign === 'center'
        ? 'center'
        : textAlign === 'right'
          ? 'flex-end'
          : 'flex-start'
      : 'flex-start'

  if (numberOfLines === 1) {
    /*
      ⚠️ 2026-11-18 修「迷你歌词强行渲染逐字」：
      这个单行分支是迷你歌词/播放条专用入口。原来它**无条件**渲染 `LineWord` 的
      `clipMode`（一层高亮文字用 width 从左到右擦出来），等于"整行扫光"——没有逐字数据
      的普通 LRC 也会被演成卡拉OK，用户看到的就是"迷你歌词有逐字、详情页却没有"。

      详情页（`PlayDetail/Vertical/Lyric.tsx:135`）的判断是
      `shouldShowWordLyric && wordLines[lineNum]?.length` —— **有真数据才上动画**，
      没数据就渲染静态 `<Text>`。这里补上同一条判断：
      只有 `isWordsForThisText`（歌词里真的带逐字时间轴，且字数与这一行完全对齐）才做扫光，
      否则整行直接用「已播放」色静态显示。
    */
    if (!isWordsForThisText) {
      return (
        <Text
          size={size}
          color={usedPlayedColor}
          style={[sharedStyle, { width: textWidth > 0 ? textWidth : 99999 }]}
          textBreakStrategy="simple"
        >
          {text}
        </Text>
      )
    }
    return (
      <View>
        <LineWord
          text={text}
          words={null}
          lineTime={lineTime}
          total={total ?? wholeTotal}
          unplayedColor={unplayedColor}
          playedColor={usedPlayedColor}
          size={size}
          textAlign={textAlign}
          fontWeight={fontWeight}
          lineHeight={lineHeight}
          clipMode={true}
          isActive={isActive}
          rowLabel={rowLabel}
        />
      </View>
    )
  }

  const isStale = measured && measureTextRef.current !== text

  const renderScrollLine = () => {
    const skia = skiaLines?.[0]
    if (isActive && skia && skia.chars.length === text.length && skia.lineEnd > 0) {
      return (
        <SkiaWordLine
          text={text}
          charStartMs={skia.chars}
          lineEndTime={skia.lineEnd}
          unplayedColor={unplayedColor}
          playedColor={usedPlayedColor}
          size={size}
          textAlign={textAlign}
          fontWeight={fontWeight}
          lineHeight={lineHeight}
          isActive={isActive}
          rnWidth={textWidth > 0 ? textWidth : undefined}
          fallbackWidth={99999}
        />
      )
    }
    if (words?.length) {
      return (
        <LineWord
          text={text}
          words={null}
          lineTime={lineTime}
          total={total ?? wholeTotal ?? 4000}
          unplayedColor={unplayedColor}
          playedColor={usedPlayedColor}
          size={size}
          textAlign={textAlign}
          fontWeight={fontWeight}
          lineHeight={lineHeight}
          clipMode={true}
          isActive={isActive}
          rowLabel={rowLabel}
        />
      )
    }
    return (
      <Text
        size={size}
        color={usedPlayedColor}
        style={[sharedStyle, { width: textWidth > 0 ? textWidth : 99999 }]}
        textBreakStrategy="simple"
      >
        {text}
      </Text>
    )
  }

  const renderLine = (line: TextLine, i: number) => {
    const skia = skiaLines?.[i]
    if (isActive && skia && skia.chars.length === line.text.length && skia.lineEnd > 0) {
      return (
        <SkiaWordLine
          key={i}
          text={line.text}
          charStartMs={skia.chars}
          lineEndTime={skia.lineEnd}
          unplayedColor={unplayedColor}
          playedColor={usedPlayedColor}
          size={size}
          textAlign={textAlign}
          fontWeight={fontWeight}
          lineHeight={lineHeight}
          isActive={isActive}
          rnWidth={line.width}
        />
      )
    }
    return (
      <LineWord
        key={i}
        text={line.text}
        words={null}
        lineTime={lineTime + lineRanges[i].lineStartTime}
        total={lineRanges[i].total}
        unplayedColor={unplayedColor}
        playedColor={usedPlayedColor}
        size={size}
        textAlign={textAlign}
        fontWeight={fontWeight}
        lineHeight={lineHeight}
        clipMode={true}
        isActive={isActive}
        rowLabel={rowLabel}
      />
    )
  }

  return (
    <View onLayout={handleWrapLayout} style={scrollWhenOverflow ? { width: '100%' } : undefined}>
      {scrollWhenOverflow ? (
        <>
          <View
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              opacity: 0,
              width: 9999,
              alignItems: 'flex-start',
            }}
            pointerEvents="none"
          >
            <Text
              key={text}
              size={size}
              style={sharedStyle}
              textBreakStrategy="simple"
              onLayout={handleScrollWidthLayout}
            >
              {text}
            </Text>
          </View>
          <View style={{ overflow: 'hidden', width: boxWidth > 0 ? boxWidth : '100%' }}>
            <Animated.View
              style={{
                flexDirection: 'row',
                justifyContent: scrollJustify,
                transform: [{ translateX: scrollX }],
              }}
            >
              {textLines.length > 0 ? (
                <View style={{ width: textWidth > 0 ? textWidth : 99999 }}>
                  {renderScrollLine()}
                </View>
              ) : (
                <Text
                  size={size}
                  color={usedPlayedColor}
                  style={[sharedStyle, { width: textWidth > 0 ? textWidth : 99999 }]}
                  textBreakStrategy="simple"
                >
                  {text}
                </Text>
              )}
            </Animated.View>
          </View>
        </>
      ) : !measured || isStale ? (
        <>
          <Text size={size} color={unplayedColor} style={sharedStyle} textBreakStrategy="simple">
            {text}
          </Text>
          <View
            key={`m-${boxWidth}`}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 }}
            pointerEvents="none"
          >
            <Text
              size={size}
              style={sharedStyle}
              textBreakStrategy="simple"
              onTextLayout={handleTextLayout}
            >
              {text}
            </Text>
          </View>
        </>
      ) : (
        <View style={boxWidth > 0 ? { width: boxWidth } : undefined}>
          {textLines.length > 0 ? (
            textLines.map((line, i) => renderLine(line, i))
          ) : (
            <LineWord
              text={text}
              words={null}
              lineTime={lineTime}
              total={total ?? wholeTotal}
              unplayedColor={unplayedColor}
              playedColor={usedPlayedColor}
              size={size}
              textAlign={textAlign}
              fontWeight={fontWeight}
              lineHeight={lineHeight}
              isActive={isActive}
              rowLabel={rowLabel}
            />
          )}
        </View>
      )}
    </View>
  )
}

const LyricWordEntry = (props: LyricWordProps) => {
  if (props.isActive || props.numberOfLines === 1 || props.scrollWhenOverflow) {
    return <MeasuredLyricWord {...props} />
  }
  return (
    <StaticLyricWord
      text={props.text}
      size={props.size}
      textAlign={props.textAlign}
      fontWeight={(props.fontWeight ?? '400') as TextStyle['fontWeight']}
      lineHeight={props.lineHeight}
      color={props.unplayedColor}
    />
  )
}

export default memo(LyricWordEntry)
