import { memo, useMemo, useEffect, useRef, useCallback } from 'react'
import {
  View,
  FlatList,
  type FlatListProps,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
  TouchableOpacity,
  PanResponder,
} from 'react-native'
import {
  type Line,
  isCurrentWordLyricForced,
  useLrcPlay,
  useLrcSet,
  useLrcWordSet,
} from '@/plugins/lyric'
import { createStyle } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
// 歌词字号 / 对齐都是「四套独立配置」字段（按 样式×方向 分档）。
// 必须用 usePlayDetailProfileValue：useSettingValue 把值缓存在 useState 里、要等延迟的
// configUpdated 才刷新，旋转后新方向首帧会读到上一个方向的值并上屏。
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import { AnimatedColorText } from '@/components/common/Text'
import LyricWord from '../components/LyricWord'
import { setSpText } from '@/utils/pixelRatio'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { useWindowSize } from '@/utils/hooks'
import { useBgPic } from '@/store/common/hook'
// 歌词配色跟随背景图明暗反色（取不到图时回落主题色，见 hook 内注释）
import useLyricColors, { type LyricColors } from '@/utils/hooks/useLyricColors'

type FlatListType = FlatListProps<Line>

interface LineProps {
  line: Line
  lineNum: number
  activeLine: number
  onLayout: (lineNum: number, height: number, width: number) => void
  onPress: (index: number) => void
  isSmallWindow?: boolean
  lyricColors?: LyricColors | null
}
const LrcLine = memo(
  ({ line, lineNum, activeLine, onLayout, onPress, isSmallWindow, lyricColors }: LineProps) => {
    const theme = useTheme()
    const lrcFontSize = usePlayDetailProfileValue('playDetail.vertical.style.lrcFontSize')
    const textAlign = usePlayDetailProfileValue('playDetail.style.align')
    const isActive = activeLine == lineNum
    const size = lrcFontSize / 10
    const isWordLyricEnabled = useSettingValue('player.isEnableWordByWordLyric')
    const wordLines = useLrcWordSet()
    const shouldShowWordLyric = isWordLyricEnabled || isCurrentWordLyricForced()
    // 当前播放行：字号 +1 并加粗（2026-09-20 由 +2 下调一号）。
    // ⚠️ 逐字歌词模式下**同样生效** —— 旧实现用 `!hasWordData` 把逐字模式排除在外，
    //    结果开了「逐字歌词」后当前行既不放大也不加粗，这个强调等于完全失效。
    //    放大/加粗带来的重新测量由 LyricWord 的 measurementCache 按 `text:size:fontWeight`
    //    缓存吸收（缓存未命中时也先渲染旧断行再后台重测），不会每帧重排。
    const displaySize = isActive ? size + 1 : size
    const lineHeight = setSpText(displaySize) * 1.3
    // 歌词加粗（player.isLyricBold）：开启后所有行（含翻译行）统一加粗，
    // 不再区分是否当前行 —— 层次仍由字号与配色维持。
    const isLyricBold = useSettingValue('player.isLyricBold')
    // ⚠️ 当前行的字重必须写 '900'，**不能**写 '700' / 'bold'：
    //    RN 0.73 在 Android 9+ 走 `Typeface.create(typeface, mWeight, mItalic)`，数值字重
    //    是原样透传的（node_modules/react-native/.../ReactFontManager.java:217）；而小米
    //    HyperOS 的 /system/etc/fonts.xml 把 MiSans 可变字体按字重映射成 wght 轴值 ——
    //    400(普通)→330、700(bold)→**450**、900→**630**。所以 '700' 只比普通粗 120/1000，
    //    肉眼几乎看不出（本机实测就是「看得到字号变大、看不到加粗」），'900' 才高出 300。
    const lineFontWeight = isActive ? '900' : isLyricBold ? '700' : '400'

    const colors = useMemo(() => {
      // 跟随背景反色：颜色本身已带 alpha，不再叠 opacity
      if (lyricColors) {
        return isActive
          ? ([lyricColors.active, lyricColors.activeTranslation, 1] as const)
          : ([lyricColors.inactive, lyricColors.inactiveTranslation, 1] as const)
      }
      return isActive
        ? ([
            theme.isDark ? theme['c-font'] : theme['c-primary-font-active'],
            theme['c-primary-alpha-200'],
            1,
          ] as const)
        : ([theme['c-450'], theme['c-400'], 0.8] as const)
    }, [isActive, theme, lyricColors])
    const wordPlayedColor = colors[0]
    const wordUnplayedColor = lyricColors?.wordUnplayed ?? theme['c-450']
    // 翻译行没有独立逐字时间戳（LX 格式仅主歌词有）。为保证翻译与原文逐字行严格同步，
    // 显式计算"原文逐字行总时长"，让翻译随原文行同一时刻开始、同一时刻结束。
    const mainWords = wordLines[lineNum]
    const wordTotal = mainWords?.length
      ? mainWords[mainWords.length - 1].startTime + mainWords[mainWords.length - 1].time
      : 4000
    const lyricLines = useLrcSet()
    const nextLineTime = lyricLines[lineNum + 1]?.time ?? Infinity
    const lineTotal = Math.min(wordTotal, nextLineTime - line.time)

    const handleLayout = ({ nativeEvent }: LayoutChangeEvent) => {
      onLayout(lineNum, nativeEvent.layout.height, nativeEvent.layout.width)
    }

    const handlePress = useCallback(() => {
      onPress(lineNum)
    }, [onPress, lineNum])

    // [歌词行] 激活诊断：某行成为当前行的瞬间（以及它激活期间配色变化时）打快照。
    // 「主歌词突然不渲染、只剩翻译行」重点看 colorMain 是否异常：
    // 主行用 colors[0]、翻译行用 colors[1]，若背景反色（lyricColors）把主行算成
    // 近透明/与背景同色，就会精确表现为「主行看不见、翻译行还在」。
    useEffect(() => {
      if (!isActive) return
      console.log('[歌词行] 激活', JSON.stringify({
        lineNum,
        text: line.text.slice(0, 30),
        branch: shouldShowWordLyric && wordLines[lineNum]?.length ? 'word' : 'normal',
        colorMain: colors[0],
        colorTranslation: colors[1],
        opacity: colors[2],
        hasBgPicColors: !!lyricColors,
        size: displaySize,
        fontWeight: lineFontWeight,
      }))
    }, [isActive, colors])

    return (
      <TouchableOpacity activeOpacity={0.7} onPress={handlePress}>
        <View
          style={[styles.line, isSmallWindow && { paddingTop: 6, paddingBottom: 6 }]}
          onLayout={handleLayout}
        >
          {shouldShowWordLyric && wordLines[lineNum]?.length ? (
            <LyricWord
              text={line.text}
              words={wordLines[lineNum]}
              lineTime={line.time}
              total={lineTotal > 0 ? lineTotal : 4000}
              unplayedColor={wordUnplayedColor}
              playedColor={wordPlayedColor}
              isActive={isActive}
              size={displaySize}
              textAlign={textAlign}
              fontWeight={lineFontWeight}
              lineHeight={lineHeight}
            />
          ) : (
            // 无逐字数据 / 逐字开关关：普通静态歌词（换行瞬间一次性变色），绝不做推进式扫色 ——
            // 没有逐字时间轴却做"随播放推进的高亮"就是假渲染（用户明确否决），宁可不动画。
            <AnimatedColorText
              style={{
                ...styles.lineText,
                textAlign,
                lineHeight,
                fontWeight: lineFontWeight,
              }}
              textBreakStrategy="simple"
              color={colors[0]}
              opacity={colors[2]}
              size={displaySize}
              animate={isActive}
            >
              {line.text}
            </AnimatedColorText>
          )}
          {line.extendedLyrics.map((lrc, index) =>
            isWordLyricEnabled && wordLines[lineNum]?.length ? (
              <LyricWord
                key={index}
                text={lrc}
                words={wordLines[lineNum]}
                lineTime={line.time}
                total={lineTotal > 0 ? lineTotal : 4000}
                unplayedColor={wordUnplayedColor}
                playedColor={colors[1]}
                isActive={isActive}
                size={size * 0.8}
                textAlign={textAlign}
                fontWeight={lineFontWeight}
                lineHeight={lineHeight * 0.8}
              />
            ) : (
              // 翻译行没有逐字时间轴：普通静态歌词，同上不做推进式扫色（假渲染已否决）
              <AnimatedColorText
                key={index}
                style={{
                  ...styles.lineTranslationText,
                  textAlign,
                  lineHeight: lineHeight * 0.8,
                  fontWeight: lineFontWeight,
                }}
                textBreakStrategy="simple"
                color={colors[1]}
                opacity={colors[2]}
                size={size * 0.8}
                animate={isActive}
              >
                {lrc}
              </AnimatedColorText>
            )
          )}
        </View>
      </TouchableOpacity>
    )
  },
  (prevProps, nextProps) => {
    return (
      prevProps.line === nextProps.line &&
      prevProps.activeLine != nextProps.lineNum &&
      nextProps.activeLine != nextProps.lineNum &&
      prevProps.onPress === nextProps.onPress &&
      prevProps.lyricColors === nextProps.lyricColors
    )
  }
)
// 歌词行高预估：首屏 / 未测量行的经验高度，仅用于「跳转到当前播放行」的初次定位。
// 真实行高在每行 onLayout 后被写回 lineHeights，getItemLayout 据此重算前缀偏移，
// 滚动落点会逐步收敛到精确值。提供 getItemLayout 后，FlatList 能直接跳到任意行，
// 不再需要「首帧同步挂载 0~当前行 所有行」（即旧 initialNumToRender={line+10} 的性能坑）。
const EST_LINE_HEIGHT = 80
const recomputeLyricPrefix = (infos: { spaceHeight: number; lineHeights: number[]; prefixOffsets: number[]; avgHeight: number }) => {
  // ⚠️ 未测量行必须用「已测量行的平均高」估算，不能用固定 EST_LINE_HEIGHT：
  // 固定 80 比真实行高（带翻译 ~65 / 无翻译 ~42）系统性偏大；而虚拟化窗口外的行永远不会
  // 被渲染、永远拿不到真实高度，固定 80 的误差会在这些行上逐行累乘 → prefixOffsets 越深
  // 偏差越大 → 进入定位 scrollToIndex 必然滚过头（当前行被顶出视口上方、露出下面几行）。
  // 用已测量行的平均高后估算逼近真实分布，偏差趋近 0；一行都没量过时退回 EST_LINE_HEIGHT。
  let sum = 0
  let cnt = 0
  for (let i = 0; i < infos.lineHeights.length; i++) {
    const h = infos.lineHeights[i]
    if (h > 0) { sum += h; cnt++ }
  }
  const avg = cnt > 0 ? sum / cnt : EST_LINE_HEIGHT
  const prefix = new Array(infos.lineHeights.length)
  let off = infos.spaceHeight
  for (let i = 0; i < infos.lineHeights.length; i++) {
    prefix[i] = off
    off += infos.lineHeights[i] ?? avg
  }
  infos.prefixOffsets = prefix
  infos.avgHeight = avg
}

const wait = async () => new Promise((resolve) => setTimeout(resolve, 100))

export default ({ active = true }: { active?: boolean }) => {
  const lyricLines = useLrcSet()
  const { line } = useLrcPlay()
  // 取一次、整列表共用：每行各调一次会挂 N 个订阅（换歌时 N 次 setState）
  const lyricColors = useLyricColors(useBgPic())
  const { height: winHeight } = useWindowSize()
  const isSmallWindow = winHeight < 700
  const flatListRef = useRef<FlatList>(null)
  const isPauseScrollRef = useRef(true)
  const scrollTimoutRef = useRef<NodeJS.Timeout | null>(null)
  const delayScrollTimeout = useRef<NodeJS.Timeout | null>(null)
  const lineRef = useRef({ line: 0, prevLine: 0 })
  const isFirstSetLrc = useRef(true)
  const scrollInfoRef = useRef<NativeSyntheticEvent<NativeScrollEvent>['nativeEvent'] | null>(null)
  const listLayoutInfoRef = useRef<{ spaceHeight: number; lineHeights: number[]; prefixOffsets: number[]; avgHeight: number }>({
    spaceHeight: 0,
    lineHeights: [],
    prefixOffsets: [],
    avgHeight: EST_LINE_HEIGHT,
  })
  const scrollCancelRef = useRef<(() => void) | null>(null)
  // 时间线基准：进歌词页的卡顿/跳脱要和 PagerView / RNN 转场的事件对齐时刻
  const mountTimeRef = useRef(Date.now())
  // [歌词页] 挂载/卸载：确认「滑入歌词页」时列表是不是全新挂载（全新挂载=首屏测量+定位跳变全部发生一遍）
  useEffect(() => {
    console.log('[歌词页] 组件挂载', JSON.stringify({ msSinceMount: 0 }))
    return () => console.log('[歌词页] 组件卸载')
  }, [])
  const isShowLyricProgressSetting = settingState.setting['playDetail.isShowLyricProgressSetting']

  const initialDistanceRef = useRef(0)
  const lastDistanceRef = useRef(0)
  const initialFontSizeRef = useRef(0)

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (evt) => evt.nativeEvent.touches.length === 2,
        onMoveShouldSetPanResponder: (evt) => evt.nativeEvent.touches.length === 2,
        onPanResponderGrant: (evt) => {
          if (evt.nativeEvent.touches.length === 2) {
            const dx = evt.nativeEvent.touches[0].pageX - evt.nativeEvent.touches[1].pageX
            const dy = evt.nativeEvent.touches[0].pageY - evt.nativeEvent.touches[1].pageY
            initialDistanceRef.current = Math.sqrt(dx * dx + dy * dy)
            lastDistanceRef.current = initialDistanceRef.current
            initialFontSizeRef.current =
              settingState.setting['playDetail.vertical.style.lrcFontSize']
          }
        },
        onPanResponderMove: (evt) => {
          if (evt.nativeEvent.touches.length === 2 && initialDistanceRef.current > 0) {
            const dx = evt.nativeEvent.touches[0].pageX - evt.nativeEvent.touches[1].pageX
            const dy = evt.nativeEvent.touches[0].pageY - evt.nativeEvent.touches[1].pageY
            const distance = Math.sqrt(dx * dx + dy * dy)
            if (!Number.isFinite(distance)) return
            lastDistanceRef.current = distance

            const scale = distance / initialDistanceRef.current
            let newSize = Math.round((initialFontSizeRef.current * scale) / 2) * 2
            newSize = Math.max(100, Math.min(newSize, 300)) // ensure within bounds

            // 手势过程中不写 store，避免每帧触发全组件树重渲染
            // 只在松手时一次性写入
          }
        },
        onPanResponderRelease: () => {
          if (initialDistanceRef.current > 0 && Number.isFinite(lastDistanceRef.current)) {
            const distance = lastDistanceRef.current
            const scale = distance / initialDistanceRef.current
            let newSize = Math.round((initialFontSizeRef.current * scale) / 2) * 2
            newSize = Math.max(100, Math.min(newSize, 300))
            if (
              Number.isFinite(newSize) &&
              settingState.setting['playDetail.vertical.style.lrcFontSize'] !== newSize
            ) {
              updateSetting({ 'playDetail.vertical.style.lrcFontSize': newSize })
            }
          }
          initialDistanceRef.current = 0
          lastDistanceRef.current = 0
        },
        onPanResponderTerminate: () => {
          initialDistanceRef.current = 0
          lastDistanceRef.current = 0
        },
      }),
    []
  )

  const handleScrollToActive = (index = lineRef.current.line, animated: boolean = true) => {
    if (index < 0) return
    if (!flatListRef.current) return
    // [歌词页] 每次定位跳转都打点：animated:false 的连续跳变就是肉眼可见的「跳脱」
    console.log('[歌词页] scrollToIndex', JSON.stringify({
      index,
      animated,
      msSinceMount: Date.now() - mountTimeRef.current,
    }))
    // getItemLayout 已提供任意行的精确偏移（已测量行用真实高度、未测量行用预估高度），
    // FlatList 可直接跳转到目标行，无需预先挂载 0~当前行所有行。
    try {
      flatListRef.current.scrollToIndex({ index, animated, viewPosition: 0.42 })
    } catch {}
  }

  const handleScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollInfoRef.current = nativeEvent
  }
  const handleScrollBeginDrag = () => {
    isPauseScrollRef.current = true
    if (delayScrollTimeout.current) {
      clearTimeout(delayScrollTimeout.current)
      delayScrollTimeout.current = null
    }
    if (scrollTimoutRef.current) {
      clearTimeout(scrollTimoutRef.current)
      scrollTimoutRef.current = null
    }
    if (scrollCancelRef.current) {
      scrollCancelRef.current()
      scrollCancelRef.current = null
    }
  }

  const onScrollEndDrag = () => {
    if (!isPauseScrollRef.current) return
    if (scrollTimoutRef.current) clearTimeout(scrollTimoutRef.current)
    scrollTimoutRef.current = setTimeout(() => {
      scrollTimoutRef.current = null
      isPauseScrollRef.current = false
      if (!playerState.isPlay) return
      handleScrollToActive()
    }, 3000)
  }

  useEffect(() => {
    return () => {
      if (delayScrollTimeout.current) {
        clearTimeout(delayScrollTimeout.current)
        delayScrollTimeout.current = null
      }
      if (scrollTimoutRef.current) {
        clearTimeout(scrollTimoutRef.current)
        scrollTimoutRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    console.log('[歌词页] 歌词数据更新', JSON.stringify({
      lines: lyricLines.length,
      firstSet: isFirstSetLrc.current,
      msSinceMount: Date.now() - mountTimeRef.current,
    }))
    listLayoutInfoRef.current.lineHeights = []
    // prefixOffsets 必须随 lineHeights 一并重算：getItemLayout 优先取 prefixOffsets[index]，
    // 只清 lineHeights 的话上一首歌的旧偏移会继续被用（旧歌行高普遍不同）→ 进入定位滚过头。
    recomputeLyricPrefix(listLayoutInfoRef.current)
    lineRef.current.prevLine = 0
    lineRef.current.line = 0
    if (!flatListRef.current) return
    flatListRef.current.scrollToOffset({
      offset: 0,
      animated: false,
    })
    if (!lyricLines.length) return
    requestAnimationFrame(() => {
      if (isFirstSetLrc.current) {
        isFirstSetLrc.current = false
        setTimeout(() => {
          isPauseScrollRef.current = false
          handleScrollToActive()
        }, 100)
      } else {
        if (delayScrollTimeout.current) clearTimeout(delayScrollTimeout.current)
        delayScrollTimeout.current = setTimeout(() => {
          handleScrollToActive(0)
        }, 100)
      }
    })
  }, [lyricLines])

  useEffect(() => {
    if (line < 0) return
    console.log('[歌词页] 切行', JSON.stringify({
      from: lineRef.current.line,
      to: line,
      msSinceMount: Date.now() - mountTimeRef.current,
    }))
    lineRef.current.prevLine = lineRef.current.line
    lineRef.current.line = line
    if (!flatListRef.current || isPauseScrollRef.current) return

    if (line - lineRef.current.prevLine != 1) {
      handleScrollToActive()
      return
    }

    handleScrollToActive()
  }, [line])

  // 进入歌词页（首次滑入挂载 / 常驻挂载后再次滑入切回）立即定位当前行并恢复自动跟随。
  // ⚠️ 旧实现只有两个定位触发点：换歌词（isFirstSetLrc 整个生命周期只消费一次）和
  //    行号变化（上方 [line] effect）。歌词页经 LyricPage 常驻挂载后再次滑入时，
  //    行号没变 → 两个触发点都不动 → 停在旧位置，必须等下一行播放才跳过去（用户实测）。
  // ⚠️ 定位落点偏深（当前行被顶出屏幕上方、露出下面几行）的根因：getItemLayout 对
  //    未测量行按 EST_LINE_HEIGHT=80 估算，而单行实际 ~46-70，估算系统性偏大 → 首次
  //    scrollToIndex 的前缀偏移比真实值大 → 滚过头。按 getItemLayout 注释的「逐步收敛」
  //    设计，在测量回流后用更新过的前缀偏移再校正两次；偏移不再变化（已收敛）或用户
  //    已开始手动滚动（isPauseScrollRef 变 true）则提前停。进入定位用 animated:false
  //    瞬时到位，避免从列表顶部一路飞过去。
  useEffect(() => {
    console.log('[歌词页] active', JSON.stringify({
      active,
      line: lineRef.current.line,
      msSinceMount: Date.now() - mountTimeRef.current,
    }))
    if (!active) return
    let cancelled = false
    let lastOffset = -1
    const correct = () => {
      if (cancelled || isPauseScrollRef.current) return
      const infos = listLayoutInfoRef.current
      const idx = lineRef.current.line
      const off = infos.prefixOffsets[idx] ?? infos.spaceHeight + idx * infos.avgHeight
      if (off === lastOffset) return
      lastOffset = off
      // [歌词页] 每次实际发生的定位校正都打点：进页后 0~1.6s 内的一串 animated:false
      // 跳变（offset 来回变）就是「进歌词页跳一下/内容上下窜」的直接证据
      console.log('[歌词页] 定位校正', JSON.stringify({
        idx,
        offset: Math.round(off),
        avgHeight: Math.round(infos.avgHeight),
        measuredLines: infos.lineHeights.filter((h) => h > 0).length,
        totalLines: infos.lineHeights.length,
        msSinceMount: Date.now() - mountTimeRef.current,
      }))
      handleScrollToActive(idx, false)
    }
    const timers = [100, 350, 700, 1100, 1600].map((d, i) =>
      setTimeout(() => {
        if (cancelled) return
        if (i === 0) isPauseScrollRef.current = false
        correct()
      }, d)
    )
    return () => {
      cancelled = true
      timers.forEach(clearTimeout)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  const handleScrollToIndexFailed: FlatListType['onScrollToIndexFailed'] = (info) => {
    console.log('[歌词页][异常] scrollToIndexFailed', JSON.stringify({
      index: info.index,
      highestMeasuredFrameIndex: info.highestMeasuredFrameIndex,
    }))
    void wait().then(() => {
      handleScrollToActive(info.index)
    })
  }

  const handleLineLayout = useCallback<LineProps['onLayout']>((lineNum, height) => {
    const infos = listLayoutInfoRef.current
    infos.lineHeights[lineNum] = height
    recomputeLyricPrefix(infos)
  }, [])

  const handleSpaceLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    const infos = listLayoutInfoRef.current
    infos.spaceHeight = nativeEvent.layout.height
    recomputeLyricPrefix(infos)
  }, [])

  const handleLinePress = useCallback(
    (index: number) => {
      if (!isShowLyricProgressSetting) return
      if (scrollTimoutRef.current) {
        clearTimeout(scrollTimoutRef.current)
        scrollTimoutRef.current = null
      }
      if (scrollCancelRef.current) {
        scrollCancelRef.current()
        scrollCancelRef.current = null
      }
      isPauseScrollRef.current = false
      const line = lyricLines[index]
      if (line) {
        global.app_event.setProgress(line.time / 1000)
      }
      handleScrollToActive(index)
    },
    [isShowLyricProgressSetting, lyricLines]
  )

  const renderItem: FlatListType['renderItem'] = useCallback(
    ({ item, index }) => {
      return (
        <LrcLine
          line={item}
          lineNum={index}
          activeLine={line}
          onLayout={handleLineLayout}
          onPress={handleLinePress}
          isSmallWindow={isSmallWindow}
          lyricColors={lyricColors}
        />
      )
    },
    [line, handleLineLayout, handleLinePress, isSmallWindow, lyricColors]
  )
  const getkey: FlatListType['keyExtractor'] = (item, index) => `${index}${item.text}`

  const spaceComponent = useMemo(
    () => (
      <View
        style={[styles.space, isSmallWindow && { paddingTop: '30%' }]}
        onLayout={handleSpaceLayout}
      ></View>
    ),
    [handleSpaceLayout, isSmallWindow]
  )

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      <FlatList
        data={lyricLines}
        renderItem={renderItem}
        keyExtractor={getkey}
        style={{ flex: 1 }}
        contentContainerStyle={isSmallWindow ? { paddingBottom: 160 } : undefined}
        ref={flatListRef}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={spaceComponent}
        ListFooterComponent={spaceComponent}
        onScrollBeginDrag={handleScrollBeginDrag}
        onScrollEndDrag={onScrollEndDrag}
        fadingEdgeLength={100}
        initialNumToRender={12}
        windowSize={8}
        getItemLayout={(_, index) => {
          const infos = listLayoutInfoRef.current
          const offset = infos.prefixOffsets[index] ?? infos.spaceHeight + index * infos.avgHeight
          const length = infos.lineHeights[index] ?? infos.avgHeight
          return { length, offset, index }
        }}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        onScroll={handleScroll}
      />
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  space: {
    paddingTop: '100%',
  },
  line: {
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 20,
    paddingRight: 20,
  },
  lineText: {
    textAlign: 'center',
  },
  lineTranslationText: {
    textAlign: 'center',
    paddingTop: 5,
  },
})
