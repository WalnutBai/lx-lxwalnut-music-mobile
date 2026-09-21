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
      {/* ⚠️ 溢出策略必须与普通歌词一致：**不给 numberOfLines**，宽度不够就交给原生折行，
          绝不截断成省略号（普通歌词就是 `AnimatedColorText` 不传 numberOfLines）。
          并且必须用 `textBreakStrategy="simple"` —— 与 LyricWord 测量层的隐藏 Text 同策略。
          两侧策略不同会导致同一段文本断点不同：测量按字符塞满，渲染按词断行时放不下，
          于是单行 Text 直接出省略号（就是"歌词正常、逐字缺字"的成因）。 */}
      <Text
        size={size}
        color={unplayedColor}
        style={sharedStyle}
        textBreakStrategy="simple"
        onLayout={handleTextLayout}
      >{text}</Text>
      {/* [DEBUG-GREEN] 绿块：已播遮罩层 */}
      <View
        ref={topRef}
        pointerEvents="none"
        style={{ position: 'absolute', left: 0, top: 0, width: 0, overflow: 'hidden', backgroundColor: debugOverlay ? 'rgba(0,255,0,0.30)' : undefined }}
      >
        {/* 遮罩层用 width 固定文字布局宽度（外层容器宽度=动画裁剪宽度，不固定会被压成 0）。
            同样不限制行数：万一该行放不下，两层一起折行，与普通歌词表现一致。 */}
        <Text
          size={size}
          color={playedColor}
          style={[sharedStyle, textWidth ? { width: textWidth } : null]}
          textBreakStrategy="simple"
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

// 断行结果只在「同样的字号 + 字重 + 容器宽度」下成立，所以缓存值里必须记住测量时的宽度。
interface CachedLines {
  lines: TextLine[]
  width: number
}
// ponytail: 缓存按 text+size+fontWeight 做 key，字号差 <1px 且宽度一致才复用
const measurementCache = new Map<string, CachedLines>()

const LyricWord = ({ text, words, lineTime, unplayedColor, playedColor, size, textAlign, fontWeight = '400', lineHeight, numberOfLines, isActive = false, total }: LyricWordProps) => {
  const cacheKey = `${text}:${size}:${fontWeight}`
  // 测量容器的可用宽度（由父级撑满决定，只能靠 onLayout 拿）
  const [boxWidth, setBoxWidth] = useState(0)
  const [textLines, setTextLines] = useState<TextLine[]>(() => measurementCache.get(cacheKey)?.lines ?? [])
  const [measured, setMeasured] = useState(() => measurementCache.has(cacheKey))
  const usedPlayedColor = isActive ? playedColor : unplayedColor

  const handleWrapLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const w = Math.round(nativeEvent.layout.width)
    setBoxWidth((prev) => (prev !== w ? w : prev))
  }, [])

  useEffect(() => {
    if (numberOfLines === 1) return
    const key = `${text}:${size}:${fontWeight}`
    const cached = measurementCache.get(key)
    // ⚠️ 断行与容器宽度强相关：宽度未知时先用现有缓存兜底，一旦宽度已知就必须一致，
    //    否则拿「按别的宽度断的行」渲染 → 该行放不下 → 行内二次折行 + 行首尾溢出。
    //    字号差 <1px 复用（0.5px 不改变断行）；字重会改变文本宽度，所以只复用同字重的缓存。
    //    宽度不符/字号不符就清空，先按普通歌词渲染完整文本，等新断行测完再切逐字。
    if (cached && (boxWidth <= 0 || cached.width === boxWidth)) {
      setTextLines(cached.lines); setMeasured(true); return
    }
    setTextLines([]); setMeasured(false)
  }, [text, size, fontWeight, boxWidth, numberOfLines])

  const handleTextLayout = (e: TextLayoutEvent) => {
    if (measured) return
    let cursor = 0
    const lines = e.nativeEvent.lines.map((line) => {
      // ⚠️ 原生按空格断行时，行尾那个空格算在本行里（cursor 必须按原始长度推进，
      //    否则字符区间与 words 时间轴错位）。但**渲染必须去掉行尾空白**：
      //    Android 居中排版的行宽 getLineWidth() 含尾随空白，尾随空格会把可见字形
      //    整体左移半个空格宽、溢出本行盒子，而遮罩层（已播色那个 overflow:hidden 的
      //    View）正好从这个盒子的左边界裁 → 行首字被削掉半边（"两边有不可显示区域"）。
      const t = line.text
      const start = cursor
      cursor += t.length
      return { text: t.replace(/\s+$/, ''), start, end: cursor, width: line.width }
    })
    if (lines.length === 0) return
    // 只接受完整的测量结果：总字符数必须等于原文长度
    // 避免容器宽度未确定时返回的不完整断行被缓存
    if (cursor !== text.length) return
    measurementCache.set(`${text}:${size}:${fontWeight}`, { lines, width: boxWidth })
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

  // 单行快速通道（外部显式要求单行时跳过测量）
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
          clipMode={true}
          isActive={isActive}
        />
      </View>
    )
  }

  // 未测量（首次遇到该文本/字号，或字号变化后缓存失效）：
  // 先按**普通歌词的方式**渲染完整文本（原生折行、不截断），同时用隐藏 Text 后台测量视觉行，
  // 测完再切到逐字分行渲染。这样测量期间绝不会出现"拿旧断行先渲染 → 一行放不下 → 省略号"。
  // 只接受完整测量（cursor === text.length）；若测量始终不完整，则一直停留在普通歌词形态，
  // 表现与普通歌词完全一致（不截断），不会缺字。
  if (!measured) {
    return (
      <View onLayout={handleWrapLayout}>
        <Text
          size={size}
          color={unplayedColor}
          style={sharedStyle}
          textBreakStrategy="simple"
        >{text}</Text>
        {/* key 带宽度：宽度一变就重挂载，保证按新宽度重新测一次断行 */}
        <View key={`m-${boxWidth}`} style={{ position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 }} pointerEvents="none">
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
    <View onLayout={handleWrapLayout}>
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
              isActive={isActive}
            />
          )}
    </View>
  )
}

export default memo(LyricWord)
