import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { View, type LayoutChangeEvent, type TextLayoutEvent } from 'react-native'
import Text from '@/components/common/Text'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { type Word } from '@/plugins/lyric'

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
  // 是否当前播放行。非激活行也常驻挂载（避免"迟挂载"吃掉句首逐字），
  // 但用暗色作为已播色，视觉上仍是普通文本。
  isActive?: boolean
  // 显式时长（毫秒）。翻译行没有独立的逐字时间戳，由调用方传入"与原文逐字行锁定的时长"，
  // 保证翻译随原文逐字行同步开始/结束；不传则回退到 words 推导或默认值。
  total?: number
}

const clock = () => {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now()
  return Date.now()
}

// 单行裁剪动画：底层未播色全文本 + 上层已播色全文本绝对定位裁剪。
// 每帧按当前歌曲时刻推进裁剪宽度，实现逐字（或逐词）揭示。
interface LineWordProps extends LyricWordProps {
  total: number
  // 子行裁剪模式：true 时用 clip（无省略号），false 时用 tail（有省略号）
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
  const widthRef = useRef(0)
  const [width, setWidth] = useState(0)
  const syncRef = useRef<{ storeMs: number; clockAt: number; isPlay: boolean } | null>(null)
  // 上一帧已写入的裁剪宽度；与本次相差 < 0.5px 视为无变化，跳过 setNativeProps，
  // 避免暂停/已唱完/未开始等非播放窗口里每帧往原生桥塞相同数据（没意义且浪费）。
  const lastWidthRef = useRef(-1)

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w <= 0) return
    widthRef.current = w
    setWidth((prev) => (Math.abs(prev - w) > 0.5 ? w : prev))
  }

  const update = () => {
    if (lineTime < 0 || widthRef.current <= 0) return
    const storeMs = playerState.progress.nowPlayTime * 1000
    const isPlay = playerState.isPlay
    // 基准时刻在以下任一情况重置：进度变化、或播放状态翻转。
    // 后者可避免"暂停→播放"切换瞬间复用陈旧的 clockAt 造成外推尖峰。
    if (!syncRef.current || syncRef.current.storeMs !== storeMs || syncRef.current.isPlay !== isPlay) {
      syncRef.current = { storeMs, clockAt: clock(), isPlay }
    }
    const rate = settingState.setting['player.playbackRate'] || 1
    // 仅在真正播放时做"墙钟外推"平滑（填补播放器低频刷新进度之间的间隙）；
    // 暂停/未播放时 nowPlayTime 已被冻结，必须让 currentMs 停留在 nowPlayTime，
    // 否则会把真实流逝的时间不断叠加到冻结进度上，导致逐字歌词"自走/抢跑"，
    // 真播放瞬间又被真实音频位置拽回，造成视觉割裂。
    const currentMs = isPlay
      ? storeMs + (clock() - syncRef.current.clockAt) * rate
      : storeMs
    let p = total > 0 ? (currentMs - lineTime) / total : 1
    p = Math.max(0, Math.min(1, p))
    const w = p * widthRef.current
    // 帧间去重：像素级无变化的裁剪直接跳过，不触碰原生桥。
    if (Math.abs(w - lastWidthRef.current) < 0.5) return
    lastWidthRef.current = w
    topRef.current?.setNativeProps({ style: { width: w } })
  }

  useEffect(() => {
    // 非激活行：上下层同色，只需静态显示底层未播文本，上层裁剪宽度置 0 即可，
    // 不启动 rAF —— 避免全屏几十上百个非激活行每帧跑动画占满 JS 线程（卡顿根因）。
    if (!isActive) {
      lastWidthRef.current = 0
      topRef.current?.setNativeProps({ style: { width: 0 } })
      return
    }
    syncRef.current = null
    lastWidthRef.current = -1
    let raf = 0
    const loop = () => {
      update()
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [lineTime, total, width, isActive])

  const sharedStyle = { textAlign, fontWeight, lineHeight } as const
  const alignSelf = textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start'
  // numberOfLines=1 时：clipMode=true → 'clip'（主歌词），不传 → 不设 ellipsizeMode（翻译行用默认 tail，文本已适配不会触发）
  const ellipsis = numberOfLines === 1 ? (clipMode ? 'clip' : undefined) : undefined

  return (
    <View style={{ position: 'relative', alignSelf }} onLayout={handleLayout}>
      <Text
        size={size}
        color={unplayedColor}
        style={sharedStyle}
        numberOfLines={numberOfLines}
        ellipsizeMode={ellipsis}
      >{text}</Text>
      <View
        ref={topRef}
        pointerEvents="none"
        style={{ position: 'absolute', left: 0, top: 0, width: 0, overflow: 'hidden' }}
      >
        <Text
          size={size}
          color={playedColor}
          style={[sharedStyle, width ? { width } : null]}
          numberOfLines={numberOfLines}
          ellipsizeMode={ellipsis}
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

// 按视觉行拆分的逐字组件：
// 1. 先用 Text.onTextLayout 测量文本实际折行后的每一行（start/end 字符索引）。
// 2. 按字符索引把 words 分配到每一视觉行，并计算该行的时间子区间。
// 3. 把一行拆成多个独立子行，每行各自做裁剪动画。
// 这样折行后第一行先跑完，再开始第二行，避免“整行裁剪”导致的多行并发推进。
const LyricWord = ({ text, words, lineTime, unplayedColor, playedColor, size, textAlign, fontWeight = '400', lineHeight, numberOfLines, isActive = false, total }: LyricWordProps) => {
  const [textLines, setTextLines] = useState<TextLine[]>([])
  const [measured, setMeasured] = useState(false)
  // 非激活行仍常驻挂载，但已播色用暗色，视觉等同普通文本；激活时切换为亮色并平滑接上。
  const usedPlayedColor = isActive ? playedColor : unplayedColor

  // 文本变化时重置测量（切行/切翻译），激活状态变化时不重置
  // 手动跳转时 isActive 变化但 text 不变，保留已有的 textLines 可避免切行闪动
  useEffect(() => {
    setMeasured(false)
    setTextLines([])
  }, [text])

  const handleTextLayout = (e: TextLayoutEvent) => {
    if (measured) return
    // 注意：RN 的 TextLayoutLine 只有 `text` 字段，没有 `start`/`end`。
    // 因此直接取 line.text 作为每行显示文本，并按累积长度重建字符偏移，
    // 用于把 words 分配到对应视觉行（避免用 undefined 的 start/end 导致整段原文重复渲染）。
    let cursor = 0
    const lines = e.nativeEvent.lines.map((line) => {
      const t = line.text
      const item = { text: t, start: cursor, end: cursor + t.length }
      cursor += t.length
      return item
    })
    // 空行时不标记已测量，等待下一次 onTextLayout 返回正确数据
    // （手动跳转时 onTextLayout 可能先返回空数组）
    if (lines.length === 0) return
    setTextLines(lines)
    setMeasured(true)
  }

  // 计算每个 word 在整行文本中的字符索引范围
  const wordRanges = useMemo(() => {
    let pos = 0
    return (words || []).map((w) => {
      const start = pos
      pos += w.text.length
      return { start, end: pos, word: w }
    })
  }, [words])

  // 判断 words 是否属于当前 text：翻译行会复用主歌词的 words，但 text 是翻译文本，长度不同，
  // 此时不能按字符索引拆分，应退化为单行整行动画（否则时间子区间会错位）。
  const totalCharCount = wordRanges.length ? wordRanges[wordRanges.length - 1].end : 0
  const isWordsForThisText = totalCharCount > 0 && totalCharCount === text.length
  const wholeTotal = words?.length
    ? words[words.length - 1].startTime + words[words.length - 1].time
    : 4000

  // 每个视觉行对应的子时间区间
  const lineRanges = useMemo<LineRange[]>(() => {
    if (!textLines.length) return []
    if (isWordsForThisText) {
      // 主歌词：按逐字数据分配到各视觉行
      return textLines.map((line) => {
        // 按字的起始位置归属到所在视觉行，保证每个字只计入一行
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
    // 翻译行/罗马音行：从主歌词继承了逐字数据（words 非空），但翻译文本长度不同，
    // 按每行文本长度比例分配总时长——长的行分到更多时间，短的行更少，节奏更接近实际歌词。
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
    // 退化兜底（无任何逐字数据）：按视觉行数均分总时长。
    const totalDuration = total ?? wholeTotal ?? 4000
    const lineCount = textLines.length
    return textLines.map((_, i) => ({
      lineStartTime: (totalDuration / lineCount) * i,
      total: totalDuration / lineCount,
    }))
  }, [textLines, wordRanges, isWordsForThisText, total, wholeTotal, words])

  const sharedStyle = { textAlign, fontWeight, lineHeight } as const
  const alignSelf = textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start'

  // 单行模式（如迷你歌词条 numberOfLines=1）：文本不会被折行，无需先用透明 Text 测量折行，
  // 直接渲染单行裁剪动画。这样可省掉"测量阶段"的 2~3 帧延迟，避免句首逐字被吃掉。
  if (numberOfLines === 1) {
    return (
      <View style={{ alignSelf }}>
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
          isActive={isActive}
        />
      </View>
    )
  }

  // 第一次测量：渲染一个与目标同样式的透明 Text，用 onTextLayout 拿到折行信息。
  // 拿到后立即切换为按行拆分的子组件，子行设 numberOfLines={1} 防止再次折行。
  if (!measured) {
    return (
      <View style={{ opacity: 0 }} pointerEvents="none">
        <Text
          size={size}
          style={sharedStyle}
          onTextLayout={handleTextLayout}
          numberOfLines={numberOfLines}
          ellipsizeMode={numberOfLines === 1 ? 'tail' : undefined}
        >{text}</Text>
      </View>
    )
  }

  return (
    <View style={{ alignSelf }}>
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
              // 所有子行统一 numberOfLines=1 防换行，翻译行不传 clipMode 用默认 ellipsis
              numberOfLines={1}
              clipMode={isWordsForThisText}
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
