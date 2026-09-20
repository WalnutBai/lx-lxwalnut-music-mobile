import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, type LayoutChangeEvent, type TextLayoutEvent } from 'react-native'
import Text from '@/components/common/Text'
import { lyricAnimDriver } from './LyricAnimDriver'
import { type Word } from '@/plugins/lyric'
import { useSettingValue } from '@/store/setting/hook'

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
}

// 单行裁剪动画：底层未播色全文本 + 上层已播色全文本绝对定位裁剪。
// 不再独立运行 RAF 循环，而是注册到全局 lyricAnimDriver 统一驱动。
interface LineWordProps extends LyricWordProps {
  total: number
  clipMode?: boolean
}
const LineWord = memo(({
  text,
  lineTime,
  total,
  unplayedColor,
  playedColor,
  size,
  textAlign,
  fontWeight = '400',
  lineHeight,
  numberOfLines,
  isActive = false,
  clipMode = false,
}: LineWordProps) => {
  const topRef = useRef<View>(null)
  const entryIdRef = useRef(`${lineTime}-${Math.random().toString(36).slice(2, 8)}`)
  const [textWidth, setTextWidth] = useState(0)
  const debugOverlay = !!useSettingValue('player.debugLyricOverlay')

  // 容器用 alignSelf 对齐，让 onLayout 返回文字实际宽度而非容器宽度。
  // 居中 → center, 居右 → flex-end, 居左 → flex-start（默认）
  const containerAlign = textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start'

  const handleTextLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w <= 0) return
    lyricAnimDriver.updateLayout(entryIdRef.current, w, 0)
    setTextWidth((prev) => (Math.abs(prev - w) > 0.5 ? w : prev))
  }, [])

  // 注册/注销到全局 driver
  useEffect(() => {
    if (!isActive) {
      topRef.current?.setNativeProps({ style: { width: 0, left: 0 } })
      return
    }
    lyricAnimDriver.register(entryIdRef.current, topRef, lineTime, total)
    if (textWidth > 0) {
      lyricAnimDriver.updateLayout(entryIdRef.current, textWidth, 0)
    }
    return () => { lyricAnimDriver.unregister(entryIdRef.current) }
  }, [isActive, lineTime, total])

  useEffect(() => {
    lyricAnimDriver.updateParams(entryIdRef.current, lineTime, total)
  }, [lineTime, total])

  const sharedStyle = { textAlign, fontWeight, lineHeight } as const

  return (
    <View style={{ position: 'relative', alignSelf: containerAlign }}>
      {/* [DEBUG-RED] 红块：文字内容宽区域 */}
      {debugOverlay && textWidth > 0 && (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: textWidth, backgroundColor: 'rgba(255,0,0,0.30)' }}
        />
      )}
      <Text
        size={size}
        color={unplayedColor}
        style={sharedStyle}
        numberOfLines={numberOfLines}
        onLayout={handleTextLayout}
      >{text}</Text>
      {/* [DEBUG-GREEN] 绿块：已播遮罩层 */}
      <View
        ref={topRef}
        pointerEvents="none"
        style={{ position: 'absolute', left: 0, top: 0, width: 0, overflow: 'hidden', backgroundColor: debugOverlay ? 'rgba(0,255,0,0.30)' : undefined }}
      >
        <Text
          size={size}
          color={playedColor}
          style={[sharedStyle, textWidth ? { width: textWidth } : null]}
          numberOfLines={numberOfLines}
        >{text}</Text>
      </View>
    </View>
  )
})

interface TextLine {
  text: string
  start: number
  end: number
}

interface LineRange {
  lineStartTime: number
  total: number
}

// ponytail: 缓存按 text+size+fontWeight 做 key，字号差 <3px 复用（2px 不改变断行）
const measurementCache = new Map<string, TextLine[]>()

const LyricWord = ({ text, words, lineTime, unplayedColor, playedColor, size, textAlign, fontWeight = '400', lineHeight, numberOfLines, isActive = false, total }: LyricWordProps) => {
  const cacheKey = `${text}:${size}:${fontWeight}`
  const [textLines, setTextLines] = useState<TextLine[]>(() => measurementCache.get(cacheKey) ?? [])
  const [measured, setMeasured] = useState(() => measurementCache.has(cacheKey))
  const usedPlayedColor = isActive ? playedColor : unplayedColor

  useEffect(() => {
    const key = `${text}:${size}:${fontWeight}`
    const cached = measurementCache.get(key)
    if (cached) { setTextLines(cached); setMeasured(true); return }
    // 字号差 <1px 复用旧缓存（0.5px 不改变断行）。
    // 但字重会改变文本宽度进而改变断行，所以只复用同字重的缓存（歌词加粗开关）。
    for (const [k, v] of measurementCache.entries()) {
      if (k.startsWith(`${text}:`) && k.endsWith(`:${fontWeight}`)) {
        const cs = parseFloat(k.split(':').slice(-2)[0])
        if (Math.abs(cs - size) < 1) { setTextLines(v); setMeasured(true); return }
        setTextLines(v); setMeasured(false); return
      }
    }
    setTextLines([]); setMeasured(false)
  }, [text, size, fontWeight])

  const handleTextLayout = (e: TextLayoutEvent) => {
    if (measured) return
    let cursor = 0
    const lines = e.nativeEvent.lines.map((line) => {
      const t = line.text
      const item = { text: t, start: cursor, end: cursor + t.length, width: line.width }
      cursor += t.length
      return item
    })
    if (lines.length === 0) return
    // 只接受完整的测量结果：总字符数必须等于原文长度
    // 避免容器宽度未确定时返回的不完整断行被缓存
    if (cursor !== text.length) return
    measurementCache.set(`${text}:${size}:${fontWeight}`, lines)
    setTextLines(lines)
    setMeasured(true)
  }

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

  const lineRanges = useMemo<LineRange[]>(() => {
    if (!textLines.length) return []
    if (isWordsForThisText) {
      return textLines.map((line) => {
        const lineWords = wordRanges
          .filter((r) => r.start >= line.start && r.start < line.end)
          .map((r) => r.word)
        const startTime = lineWords[0]?.startTime ?? 0
        const total = lineWords.length
          ? lineWords[lineWords.length - 1].startTime + lineWords[lineWords.length - 1].time - startTime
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

  const sharedStyle = { textAlign, fontWeight, lineHeight } as const

  // 单行快速通道
  if (numberOfLines === 1) {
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
          numberOfLines={1}
          clipMode={true}
          isActive={isActive}
        />
      </View>
    )
  }

  // 测量阶段：隐藏 Text 自由换行，onTextLayout 获取视觉行。
  // 只接受完整测量（cursor === text.length），避免宽度未确定时的错误断行。
  if (!measured && textLines.length === 0) {
    return (
      <View style={{ opacity: 0 }} pointerEvents="none">
        <Text
          size={size}
          style={sharedStyle}
          textBreakStrategy="simple"
          onTextLayout={handleTextLayout}
        >{text}</Text>
      </View>
    )
  }

  // 有 fallback textLines：显示旧 textLines 的 LineWord，同时后台测量新字号
  if (!measured && textLines.length > 0) {
    return (
      <View>
        {textLines.map((line, i) => (
          <LineWord
            key={i}
            text={line.text}
            words={null}
            lineTime={lineTime + (lineRanges[i]?.lineStartTime ?? 0)}
            total={lineRanges[i]?.total ?? 4000}
            unplayedColor={unplayedColor}
            playedColor={usedPlayedColor}
            size={size}
            textAlign={textAlign}
            fontWeight={fontWeight}
            lineHeight={lineHeight}
            numberOfLines={1}
            clipMode={true}
            isActive={isActive}
          />
        ))}
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 }} pointerEvents="none">
          <Text
            size={size}
            style={sharedStyle}
            textBreakStrategy="simple"
            onTextLayout={handleTextLayout}
          >{text}</Text>
        </View>
      </View>
    )
  }

  return (
    <View>
      {textLines.length > 0
        ? textLines.map((line, i) => (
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
              numberOfLines={1}
              clipMode={true}
              isActive={isActive}
            />
          ))
        : (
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
              numberOfLines={numberOfLines}
              isActive={isActive}
            />
          )}
    </View>
  )
}

export default memo(LyricWord)
