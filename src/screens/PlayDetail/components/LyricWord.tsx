import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { View, Animated, type LayoutChangeEvent, type TextLayoutEvent, type TextStyle } from 'react-native'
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
  // 单行滚动（跑马灯）：窄容器（如 MiniLyric 播放条）下强制单行，文本超宽时整体向左循环滚动
  scrollWhenOverflow?: boolean
  // 调试标签：区分同一屏里挂载的多份实例（如 MiniLyric 的「当前行」/「翻译行」）
  rowLabel?: string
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

  const sharedStyle: TextStyle = { textAlign, fontWeight: fontWeight as TextStyle['fontWeight'], lineHeight }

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

// 断行结果只在「同样的字号 + 字重 + 容器宽度」下成立，所以缓存 key 必须带容器宽度。
// 同一句词可能同时挂在多个不同宽度的容器里（主歌词列 / 横屏列 / MiniLyric 播放条，
// 后者 alignItems:flex-start 让 LyricWord 外层宽 = 文字宽，更窄）。若 key 不带宽度，
// 这些实例会互相用各自的 width 抢同一份缓存、useLayoutEffect 又因「缓存宽≠本行宽」
// 把测量作废 → 来回重测 → boxWidth 在 90/108 间乒乓跳、诊断日志刷 20 遍。带宽度后
// 各宽度独立成 key，互不污染，振荡消失。
const measurementCache = new Map<string, TextLine[]>()

const LyricWord = ({ text, words, lineTime, unplayedColor, playedColor, size, textAlign, fontWeight = '400', lineHeight, numberOfLines, isActive = false, total, scrollWhenOverflow = false, rowLabel = '' }: LyricWordProps) => {
  const tag = rowLabel ? `[${rowLabel}] ` : ''
  // 测量容器的可用宽度（从父级撑满/内容宽来，只能靠 onLayout 拿）
  const [boxWidth, setBoxWidth] = useState(0)
  const [textLines, setTextLines] = useState<TextLine[]>([])
  const [measured, setMeasured] = useState(false)
  // 单行滚动：整段文本自然宽（用于判断是否超出容器宽并驱动平移距离）
  const [textWidth, setTextWidth] = useState(0)
  const scrollX = useRef(new Animated.Value(0)).current
  // ⚠️ 跨文本污染防护：textLines 只属于「最近一次成功测量的 text」。VirtualizedList 回收
  // 复用实例时 text 已变、textLines 仍是上一首词的状态；渲染/诊断前必须用这个 ref 判定
  // 「当前 textLines 是否属于当前 text」，否则会先画一帧别人的词（用户看到的「文案乱跳/频闪」）。
  const measureTextRef = useRef('')
  const usedPlayedColor = isActive ? playedColor : unplayedColor
  // 播放状态（复用全局 hook）：暂停时冻结滚动帧循环，防止 RAF 空转刷日志/耗电
  const isPlay = useIsPlay()

  const handleWrapLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const w = Math.round(nativeEvent.layout.width)
    setBoxWidth((prev) => (prev !== w ? w : prev))
  }, [])

  useLayoutEffect(() => {
    if (numberOfLines === 1) return
    // 单行滚动模式（播放条等窄容器）：整段作为一行，不按宽度断行。
    // 文本超宽时由外层 translateX 动画横向滚动，故无需、也不应做折行测量。
    if (scrollWhenOverflow) {
      setTextLines([{ text, start: 0, end: text.length }])
      setMeasured(true)
      measureTextRef.current = text
      // ⚠️ 换句必须立刻作废 textWidth：否则新句先拿「上一句的测量宽」渲染，新文本比旧宽长
      //    时被 width:旧宽 截成两行（浮层占位高度 92↔68 抖动、视觉"突然跳行"），等隐藏
      //    测量回填后才跳回一行（"又突然正常"）。置 0 后渲染走 99999 单行兜底
      //    （overflow:hidden 只裁不折），测量回填前绝不折行。
      setTextWidth(0)
      return
    }
    // 断行与容器宽度强相关：缓存 key 直接带宽度（`text:size:fontWeight:boxWidth`）。
    // 只有「同文本 + 同字号 + 同字重 + 同容器宽度」才命中。宽度未知(=0)或没命中则清空、
    // 退回普通歌词形态（整段文本 + 后台按真实宽度重测），绝不渲染宽度对不上的缓存行。
    // 各宽度独立成 key，多个容器里的同一句词互不污染，消除 boxWidth 反复跳的振荡。
    if (boxWidth > 0) {
      const cached = measurementCache.get(`${text}:${size}:${fontWeight}:${boxWidth}`)
      if (cached) {
        setTextLines(cached); setMeasured(true); measureTextRef.current = text; return
      }
    }
    setTextLines([]); setMeasured(false); measureTextRef.current = ''
  }, [text, size, fontWeight, boxWidth, numberOfLines])

  const handleTextLayout = (e: TextLayoutEvent) => {
    // 已为本 text 测过则跳过（含缓存命中）；stale/新 text 时 measureTextRef 已被
    // useLayoutEffect 清空为 ''，这里会继续测量，不会卡在旧 measured 上。
    if (measureTextRef.current === text) return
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
    // 单行滚动模式：记录整段文本自然宽（hidden 测量 Text 不约束宽度，故仅一行，
    // lines[0].width 即整段宽）。超宽判断与平移距离都依赖它。
    if (scrollWhenOverflow) setTextWidth(lines[0]?.width ?? 0)
    // 只接受完整的测量结果：总字符数必须等于原文长度
    // 避免容器宽度未确定时返回的不完整断行被缓存
    if (cursor !== text.length) return
    // 仅当宽度已知才落缓存：width=0 的占位条目不会被 useLayoutEffect 命中（它要求 boxWidth>0）。
    if (boxWidth > 0) measurementCache.set(`${text}:${size}:${fontWeight}:${boxWidth}`, lines)
    setTextLines(lines)
    setMeasured(true)
    measureTextRef.current = text
  }

  // 滚动模式专用：测量整段自然宽（判断"是否超宽 + 平移距离"）。
  // ⚠️ 必须用 onLayout、且把隐藏测量容器撑到超宽（width:9999），否则：
  //   ① onTextLayout 在 `position:absolute + opacity:0` 的隐藏 Text 上经常不触发 → textWidth 恒 0 → 不滚动；
  //   ② 不撑宽时 Text 会按容器宽折行，onLayout 拿到的是折行后宽度而非自然宽。
  // 撑到 9999 后 Text 单行排版，onLayout.width = 整段自然宽，跨 RN 版本都稳。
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

  // Skia 真逐字：把逐字时间轴摊到每个字符（字符在所属词内按位置线性取时刻）。
  // 仅当逐字字符总数与文本长度完全一致时可用（isWordsForThisText），下标即全局字符下标。
  const charStartMs = useMemo(() => {
    if (!isWordsForThisText || !words?.length) return null
    const arr: number[] = []
    for (const w of words) {
      const len = w.text.length
      for (let i = 0; i < len; i++) arr.push(w.startTime + (i / len) * w.time)
    }
    return arr
  }, [words, isWordsForThisText])

  // 每个视觉行的 Skia 逐字数据：字符时刻切片 + 该行唱完的绝对时刻
  // ⚠️ words[].startTime 是「行内相对时刻」（行首=0），而 driver 比对的是
  // 歌曲绝对时刻（line.time 是绝对值）——必须 + lineTime 换算，否则
  // currentMs 恒 >= endTime，高亮瞬间拉满（2026-09-24 日志实证：t=80123 vs endTime=2936）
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

  // [逐字渲染] 行决策诊断：打印每行走 Skia 还是 LineWord 以及判定依据
  useEffect(() => {
    if (!measured) return
    if (measureTextRef.current !== text) return
    // 跳过「text 已变、textLines 仍是旧词」的过渡帧（VirtualizedList 回收复用 / 首帧）。
    // 这类帧下 lines 里是上一句的词，打印出来会与 text 错配、误导排查；实际渲染已由
    // useLayoutEffect 在 paint 前修正，这里只记录「渲染用的 textLines 与 text 一致」的帧。
    const renderedText = scrollWhenOverflow
      ? (textLines[0]?.text ?? '')
      : textLines.map((l) => l.text).join('')
    if (renderedText !== text) return
    const lines = textLines.map((line, i) => {
      const skia = skiaLines?.[i]
      return {
        i,
        text: line.text,
        start: line.start,
        charsLen: skia ? skia.chars.length : -1,
        textLen: line.text.length,
        lineEnd: skia ? skia.lineEnd : -1,
        mode: skia && skia.chars.length === line.text.length && skia.lineEnd > 0 ? 'skia' : 'line',
      }
    })
    console.log(`${tag}[逐字渲染] 行决策`, JSON.stringify({
      row: rowLabel,
      text,
      textLen: text.length,
      wordsLen: words?.length ?? 0,
      totalCharCount,
      isWordsForThisText,
      // 逐字词元原文：排查「有逐字数据却被判不可用」——看词元文本与行文本差在哪
      // （下标错位配到别的行 / 括号和声 / 空格全半角差异），字元总数必须与行文本等长才可用。
      wordTexts: words?.map((w) => w.text) ?? [],
      boxWidth,
      charStartMsLen: charStartMs?.length ?? 0,
      lines,
    }))
  }, [text, textLines, skiaLines, measured, boxWidth, charStartMs, isWordsForThisText, words, totalCharCount])

  // 宽度诊断：boxWidth / textWidth 任一项变化时打印（带 rowLabel），一眼看出某条线是不是被量成 0。
  // 翻译行「不渲染」的常见根因就是它的 boxWidth 在浮层里被量成 0（overlayLayout 未定位 →
  // 绝对定位父容器无宽度 → width:'100%' 解析为 0 → 整段被 overflow:hidden 裁没）。
  useEffect(() => {
    if (!rowLabel) return
    console.log(`${tag}[宽度诊断]`, JSON.stringify({
      boxWidth,
      textWidth,
      textLen: text.length,
      overflow: boxWidth > 0 && textWidth > boxWidth,
      distance: boxWidth > 0 ? textWidth - boxWidth : 0,
    }))
  }, [rowLabel, boxWidth, textWidth, text.length])

  // [歌词行] 激活快照：主歌词区某行成为当前行的瞬间打状态（测量态/断行数/有无逐字）。
  // 「普通歌词突然不渲染」时对照：该行若长期停在 measured=false / textLines=[] 就是本组件嫌疑。
  useEffect(() => {
    if (!isActive) return
    console.log(`${tag}[歌词行] 激活`, JSON.stringify({
      text: text.slice(0, 30),
      measured,
      boxWidth,
      linesCount: textLines.length,
      hasWords: !!words?.length,
      isWordsForThisText,
      scrollWhenOverflow,
    }))
    // measured/boxWidth/textLines 在激活瞬间往往还是过渡值，测量完成后补一帧
  }, [isActive, measured, boxWidth, textLines.length])

  // [歌词行][异常] 测量卡死看门狗：boxWidth 已知却 2s 内测不完（onTextLayout 不触发 /
  // cursor 恒不等于 text.length）→ 该行一直停留在普通形态；若连普通形态的 Text 也没了，
  // 问题在父层（列表/布局），这条日志能把两层嫌疑切开。
  useEffect(() => {
    if (measured || boxWidth <= 0 || !text) return
    const timer = setTimeout(() => {
      if (!measured && measureTextRef.current !== text) {
        console.log('[歌词行][异常] 测量未完成', JSON.stringify({
          text: text.slice(0, 30),
          textLen: text.length,
          boxWidth,
          size,
          fontWeight,
        }))
      }
    }, 2000)
    return () => clearTimeout(timer)
  }, [measured, boxWidth, text, size, fontWeight])

  // 单行滚动：跟随「当前播放进度」横向位移，而非独立 loop 自启动。
  // 满足三条：① 仅超出容器宽(distance=textWidth-boxWidth)才滚，位移量即超出距离；
  //          ② 仅 overflow 且当前行(isActive)才开，放得下 / 非当前行不滚；
  //          ③ 播到哪滚到哪——行首(fitFrac 比例内)静止，超过后才随进度把被裁的尾部平移出来，
  //             且每帧由「当前播放时刻 vs 本行 lineTime/total」重算 → 换句即归零，不会把下一句带着滚走。
  // ⚠️ 之前用 Animated.loop：自挂载就滚、且 scrollX 跨句不归位 → 行首瞬间滚出屏幕、换句时
  //    上一句的动画把下一句也拖走（用户原话"刚开始播放就滚到屏幕外、第二段话还没渲染就滚没"）。
  //    现改为 RAF 每帧用 playerState 当前时刻重算 scrollX，与逐字高亮同源时钟，天然同步且逐句独立。
  // ⚠️ 暂停时必须停帧：旧实现 tick 无条件 requestAnimationFrame 续跑，暂停后进度不变、
  //    scrollX 每帧算出同值，但帧循环+诊断日志永转（用户实测"暂停状态下疯狂渲染刷日志"）。
  //    现按 useIsPlay 门控：暂停即冻结当前位移并停帧，恢复播放由 isPlay 变化重启循环
  //    （重启后首帧按当前进度重算 scrollX，画面位置无缝衔接）。
  useEffect(() => {
    if (!scrollWhenOverflow || !isActive || !isPlay) return
    if (boxWidth <= 0 || textWidth <= boxWidth) {
      scrollX.setValue(0)
      return
    }
    const clock = () => (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now()
    const distance = textWidth - boxWidth
    const fitFrac = Math.min(0.98, boxWidth / textWidth) // 容器能放下的文本比例 → 该比例内的进度不滚
    const lineTotal = total ?? wholeTotal ?? 4000
    // 截断比例：整行里「非截断(屏幕内可见)」占比 = fitFrac；「截断(必须滚动才露出)」占比 = 1 - fitFrac
    const nonTruncFrac = boxWidth > 0 && textWidth > 0 ? Math.min(1, boxWidth / textWidth) : 1
    const truncFrac = 1 - nonTruncFrac
    const truncChars = Math.round(text.length * truncFrac)
    const nonTruncChars = text.length - truncChars
    console.log(`${tag}[滚动] 启动`, JSON.stringify({
      row: rowLabel,
      text,
      boxWidth,
      textWidth,
      distance,
      fitFrac: +fitFrac.toFixed(3),
      nonTruncFrac: +nonTruncFrac.toFixed(3),
      truncFrac: +truncFrac.toFixed(3),
      nonTruncChars,
      truncChars,
      lineTime,
      lineTotal,
      nowPlayTime: +playerState.progress.nowPlayTime.toFixed(3),
    }))
    let raf = 0
    let syncStoreMs = -1
    let syncClockAt = 0
    let lastLog = 0
    const tick = () => {
      const storeMs = playerState.progress.nowPlayTime * 1000
      const isPlay = playerState.isPlay
      const rate = settingState.setting['player.playbackRate'] || 1
      if (syncStoreMs !== storeMs || !isPlay) { syncStoreMs = storeMs; syncClockAt = clock() }
      const currentMs = isPlay ? storeMs + (clock() - syncClockAt) * rate : storeMs
      const p = lineTotal > 0 ? Math.max(0, Math.min(1, (currentMs - lineTime) / lineTotal)) : 1
      // 行首 fitFrac 比例内静止；超过后随进度把被裁尾部平移出来（sp:0→1）。
      // ⚠️ 滚动段整体调快 200ms（用户要求）：静止期起点不变（仍到 fitFrac 进度才开始滚），
      //    滚动终点从「行末」提前到「行末前 200ms」——不再压着换句才滚到头。
      //    极短行（滚动窗被压缩到 <=0）时分母钳到 >=1ms，sp 由 0/1 钳制兜底。
      const relMs = currentMs - lineTime
      const SCROLL_AHEAD_MS = 200
      const scrollStartMs = fitFrac * lineTotal
      const scrollEndMs = lineTotal - SCROLL_AHEAD_MS
      const sp = fitFrac >= 1
        ? 0
        : Math.max(0, Math.min(1, (relMs - scrollStartMs) / Math.max(1, scrollEndMs - scrollStartMs)))
      const newScrollX = -distance * sp
      scrollX.setValue(newScrollX)
      const now = clock()
      if (now - lastLog > 100) {
        lastLog = now
        // 可视窗口在「原文内容坐标」上的起止（px）：[-scrollX, -scrollX + boxWidth]
        const winStart = -newScrollX
        const winEnd = -newScrollX + (boxWidth > 0 ? boxWidth : 0)
        const ciStart = textWidth > 0 ? Math.round((winStart / textWidth) * text.length) : 0
        const ciEnd = textWidth > 0 ? Math.round((winEnd / textWidth) * text.length) : text.length
        console.log(`${tag}[滚动] 帧`, JSON.stringify({
          row: rowLabel,
          relMs: Math.round(currentMs - lineTime),
          p: +p.toFixed(3),
          sp: +sp.toFixed(3),
          scrollX: Math.round(newScrollX),
          distance,
          windowPx: `[${Math.round(winStart)}~${Math.round(winEnd)}]/${textWidth}`,
          visibleChars: `${Math.max(0, ciStart)}~${Math.min(text.length, ciEnd)}/${text.length}`,
          isTruncating: sp > 0,
          isPlay,
        }))
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    // ⚠️ 清理只停帧、不归零：isPlay 在依赖里，暂停会先走清理再进入「暂停冻结」早退分支，
    //    若这里 setValue(0) 暂停瞬间画面会跳回行首。归零由「textWidth<=boxWidth」分支承担
    //    （换句时 useLayoutEffect 先把 textWidth 置 0 → effect 重跑 → scrollX 归零），
    //    恢复播放后首帧也会按当前进度重算，无需在此兜底。
    return () => { cancelAnimationFrame(raf); console.log(`${tag}[滚动] 停止`, JSON.stringify({ row: rowLabel, text })) }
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

  const sharedStyle: TextStyle = { textAlign, fontWeight: fontWeight as TextStyle['fontWeight'], lineHeight }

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

  // 跨文本判定：textLines 不属于当前 text（实例被 VirtualizedList 回收复用、text 已变）
  // → 当作未测量，按普通歌词渲染 + 后台重测，绝不画一帧别人的词。
  const isStale = measured && measureTextRef.current !== text

  // [歌词行][异常] 跨文本回收：实例被复用到新文本上时打点。若「突然不渲染」发生时
  // 恰好出现这条且之后没有恢复日志，说明回收后重测流程卡住了。
  useEffect(() => {
    if (!isStale) return
    console.log(`${tag}[歌词行][异常] 跨文本回收复用`, JSON.stringify({
      newText: text.slice(0, 30),
      staleText: measureTextRef.current.slice(0, 30),
    }))
  }, [isStale, text])

  // 滚动模式专用单行渲染：整段固定为自然宽（textWidth），绝不在可视区内折行。
  // ⚠️ 一律用当前 `text` prop 渲染，绝不碰 textLines[i].text —— 滚动模式 textLines 由
  // useLayoutEffect 同步置为 [{text,0,len}]，理论上与 text 一致；但列表回收复用瞬间
  // textLines 可能滞后一帧，若此处用 line.text 就会画出上一句的词（跨文本污染）。
  // 当前句恒等于 props.text，下文直接用 text，从根上消除该风险。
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
        />
      )
    }
    // 非逐字行（翻译/罗马音/无词数据）分两种：
    // · 传入了 words 但字符对齐不过（迷你条翻译行复用主行逐字数据，与歌词页 Vertical/Lyric.tsx:155
    //   完全同源同守卫）→ LineWord 按行时长线性同步扫色，与歌词页翻译行动效一致。
    // · 完全没有 words（整首无逐字数据的歌的当前行）→ 恒静态：没有时间轴的推进就是假渲染
    //   （用户明确否决："网易没有逐字歌词的音乐你也渲染上了"）。
    //   迷你条静态行唯一动效是跑马灯滚动（本文件上方 translateX 驱动）。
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
        />
      )
    }
    return (
      <Text
        size={size}
        color={usedPlayedColor}
        style={[sharedStyle, { width: textWidth > 0 ? textWidth : 99999 }]}
        textBreakStrategy="simple"
      >{text}</Text>
    )
  }

  // 单行渲染：当前行走 Skia 真逐字，其余回退 LineWord（翻译/罗马音/无逐字数据行）。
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
      />
    )
  }

  return (
    // ⚠️ 测量外层【绝不】设 width: boxWidth：设了会与自身 onLayout 形成宽度自反馈死循环
    // （flex-start 父容器下外层宽 = 内容宽，style 宽与孩子自然宽打架 → onLayout 回报别的宽 →
    //   setBoxWidth → 又测 → boxWidth 在两个值间乒乓，表现为「文案在换行/不换行间疯狂闪」）。
    // 正确做法：普通模式下外层只量父级/内容宽（稳定，不受内部 width 影响），width:boxWidth 只下放到
    // 【内层、不带 onLayout】的内容容器，宽度闭环不再回灌到测量元素，振荡消失。
    // 滚动模式例外：外层必须显式 width:'100%'，否则在 MiniLyric 这类未 stretch 的父容器里
    // 会被缩成文字内容宽（boxWidth=90），导致未测量期先把 11 字折成三行。
    <View onLayout={handleWrapLayout} style={scrollWhenOverflow ? { width: '100%' } : undefined}>
      {scrollWhenOverflow ? (
        // ===== 单行滚动（跑马灯）模式：强制单行，超宽时整体向左循环滚动 =====
        <>
          {/* 始终挂载的隐藏测量：容器撑到超宽(width:9999)让 Text 单行排版，
              用 onLayout（比 onTextLayout 稳）读整段自然宽 → textWidth。
              选中「自动启动播放详情页」时浮层首帧在隐藏态渲染，onTextLayout 更不可靠，
              故这里用 onLayout；textWidth 一旦 > boxWidth，跑马灯动画即启动。 */}
          <View style={{ position: 'absolute', left: 0, top: 0, opacity: 0, width: 9999, alignItems: 'flex-start' }} pointerEvents="none">
            <Text
              size={size}
              style={sharedStyle}
              textBreakStrategy="simple"
              onLayout={handleScrollWidthLayout}
            >{text}</Text>
          </View>
          {/* 始终渲染滚动结构（不依赖 measured / isStale 门控，避免 numberOfLines={1} 截断闪现）。
              外层 overflow:hidden 裁切可视区；内层整段固定为自然宽（textWidth）或超宽占位(99999)，
              保证任意时刻都单行、绝不折行/省略号；超宽时 Animated.View 整体向左循环平移。 */}
          <View style={{ overflow: 'hidden', width: boxWidth > 0 ? boxWidth : '100%' }}>
            <Animated.View style={{ flexDirection: 'row', transform: [{ translateX: scrollX }] }}>
              {textLines.length > 0 ? (
                // ⚠️ 必须给内层定宽：row 容器会以「至多可视宽」约束子元素测量，LineWord 内的
                // Text 拿到该约束就会按可视宽折行（症状：翻译行被折成两行、却还带着滚动效果）。
                // 显式 width 后 Yoga 按定值测量，Text 永远单行；未测出自然宽时用 99999 超宽占位。
                // （Skia 逐字行自带画布宽不受影响，翻译/无词行走 LineWord 全靠这层兜底。）
                <View style={{ width: textWidth > 0 ? textWidth : 99999 }}>
                  {renderScrollLine()}
                </View>
              ) : (
                <Text
                  size={size}
                  color={usedPlayedColor}
                  style={[sharedStyle, { width: textWidth > 0 ? textWidth : 99999 }]}
                  textBreakStrategy="simple"
                >{text}</Text>
              )}
            </Animated.View>
          </View>
        </>
      ) : (
        // ===== 普通多行模式（主歌词列）：按 boxWidth 断行 =====
        !measured || isStale ? (
          // 未测量（首次遇到该文本/字号，或字号变化后缓存失效，或实例被回收复用）：
          // 先按**普通歌词的方式**渲染完整文本（原生折行、不截断），同时用隐藏 Text 后台测量视觉行，
          // 测完再切到逐字分行渲染。测量期间绝不会出现"拿旧断行先渲染 → 一行放不下 → 省略号"。
          // 只接受完整测量（cursor === text.length）；若测量始终不完整则一直停留普通形态，不缺字。
          <>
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
          </>
        ) : (
          // 已测量且属于当前 text：width:boxWidth 锚定到内层（不带 onLayout），外层只测量。
          // 锚定避免 Skia 画布宽（墨迹宽+1）与 Text 排版宽差 1~2px 反向改写 boxWidth 触发死循环。
          <View style={boxWidth > 0 ? { width: boxWidth } : undefined}>
            {textLines.length > 0
              ? textLines.map((line, i) => renderLine(line, i))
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
      )}
    </View>
  )
}

export default memo(LyricWord)
