import { memo, useMemo, useEffect, useRef, useCallback, useState } from 'react'
import {
  View,
  FlatList,
  FlatListProps,
  LayoutChangeEvent,
  NativeSyntheticEvent,
  NativeScrollEvent,
  TouchableOpacity,
  PanResponder,
} from 'react-native'
import {
  type Line,
  type WordLines,
  isCurrentWordLyricForced,
  useLrcPlay,
  useLrcSet,
  useLrcWordSet,
} from '@/plugins/lyric'
import { createStyle } from '@/utils/tools'
import { updateSetting } from '@/core/common'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import { AnimatedColorText } from '@/components/common/Text'
import LyricWord from '../components/LyricWord'
import FoliaSurface from '../folia/FoliaSurface'
import InterludeDots, { isBreathingInterlude } from '../components/InterludeDots'
import { setSpText } from '@/utils/pixelRatio'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { useWindowDimensions } from 'react-native'
import useLyricColors, { type LyricColors } from '@/utils/hooks/useLyricColors'
import { togglePlay } from '@/core/player/player'
import { useIsPlay } from '@/store/player/hook'
import { Icon } from '@/components/common/Icon'
import LiquidGlass, {
  PLAY_DETAIL_GLASS_SOURCE_ID,
  useLiquidGlassActive,
} from '@/components/player/PlayerBar/LiquidGlass'

type FlatListType = FlatListProps<Line>

interface LineProps {
  line: Line
  lineNum: number
  activeLine: number
  wordLines: WordLines
  nextLineTime: number
  theme: ReturnType<typeof useTheme>
  fontSize: number
  lineHeight: number
  textAlign: 'left' | 'center' | 'right'
  fontWeight: '700' | '400'
  shouldShowWordLyric: boolean
  enablePress: boolean
  onLayout: (lineNum: number, height: number, width: number) => void
  onPress: (index: number) => void
  isSmallWindow?: boolean
  lyricColors?: LyricColors | null
}
const LrcLine = memo(
  ({
    line,
    lineNum,
    activeLine,
    wordLines,
    nextLineTime,
    theme,
    fontSize,
    lineHeight,
    textAlign,
    fontWeight: lineFontWeight,
    shouldShowWordLyric,
    enablePress,
    onLayout,
    onPress,
    isSmallWindow,
    lyricColors,
  }: LineProps) => {
    const isActive = activeLine == lineNum
    const displaySize = fontSize

    const colors = useMemo(() => {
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
    const mainWords = wordLines[lineNum]
    const wordTotal = mainWords?.length
      ? mainWords[mainWords.length - 1].startTime + mainWords[mainWords.length - 1].time
      : 4000
    const lineTotal = Math.min(wordTotal, nextLineTime - line.time)
    const isBlankLine = line.text.trim() === '' && line.extendedLyrics.every((lrc) => !lrc.trim())
    const interludeEnd = Number.isFinite(nextLineTime) ? nextLineTime : 0
    const showInterludeDots =
      isActive && isBlankLine && isBreathingInterlude(line.time, interludeEnd)

    const handleLayout = ({ nativeEvent }: LayoutChangeEvent) => {
      onLayout(lineNum, nativeEvent.layout.height, nativeEvent.layout.width)
    }

    const handlePress = useCallback(() => {
      onPress(lineNum)
    }, [onPress, lineNum])

    const lineBody = (
      <View
        style={[styles.line, isSmallWindow && { paddingTop: 6, paddingBottom: 6 }]}
        onLayout={handleLayout}
      >
        {isBlankLine ? (
          showInterludeDots ? (
            <InterludeDots
              startTimeMs={line.time}
              endTimeMs={interludeEnd}
              color={wordPlayedColor}
              fontSize={displaySize}
              lineHeight={lineHeight}
              align={textAlign}
            />
          ) : (
            <View style={{ height: lineHeight }} />
          )
        ) : shouldShowWordLyric && wordLines[lineNum]?.length ? (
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
            rowLabel={`歌词页主行${lineNum}`}
          />
        ) : (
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
          shouldShowWordLyric && wordLines[lineNum]?.length ? (
            <LyricWord
              key={index}
              text={lrc}
              words={wordLines[lineNum]}
              lineTime={line.time}
              total={lineTotal > 0 ? lineTotal : 4000}
              unplayedColor={wordUnplayedColor}
              playedColor={colors[1]}
              isActive={isActive}
              size={displaySize * 0.8}
              textAlign={textAlign}
              fontWeight={lineFontWeight}
              lineHeight={lineHeight * 0.8}
              rowLabel={`歌词页翻译${lineNum}`}
            />
          ) : (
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
              size={displaySize * 0.8}
              animate={isActive}
            >
              {lrc}
            </AnimatedColorText>
          )
        )}
      </View>
    )
    return enablePress ? (
      <TouchableOpacity activeOpacity={0.7} onPress={handlePress}>
        {lineBody}
      </TouchableOpacity>
    ) : (
      lineBody
    )
  },
  (prevProps, nextProps) => {
    const unchanged =
      prevProps.line === nextProps.line &&
      prevProps.wordLines === nextProps.wordLines &&
      prevProps.nextLineTime === nextProps.nextLineTime &&
      prevProps.theme === nextProps.theme &&
      prevProps.lyricColors === nextProps.lyricColors &&
      prevProps.fontSize === nextProps.fontSize &&
      prevProps.lineHeight === nextProps.lineHeight &&
      prevProps.textAlign === nextProps.textAlign &&
      prevProps.fontWeight === nextProps.fontWeight &&
      prevProps.shouldShowWordLyric === nextProps.shouldShowWordLyric &&
      prevProps.enablePress === nextProps.enablePress &&
      prevProps.isSmallWindow === nextProps.isSmallWindow &&
      prevProps.onPress === nextProps.onPress
    if (!unchanged) return false
    return prevProps.activeLine != nextProps.lineNum && nextProps.activeLine != nextProps.lineNum
  }
)

interface ListLayoutInfo {
  spaceHeight: number
  lineHeights: number[]
  prefixOffsets: number[]
  avgHeight: number
  fallbackHeight: number
}

const recomputeLyricPrefix = (infos: ListLayoutInfo) => {
  let sum = 0
  let cnt = 0
  for (let i = 0; i < infos.lineHeights.length; i++) {
    const h = infos.lineHeights[i]
    if (h > 0) {
      sum += h
      cnt++
    }
  }
  const avg = cnt > 0 ? sum / cnt : infos.fallbackHeight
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

export default ({ active = true, foliaActive = active, immersive = false }: {
  active?: boolean; foliaActive?: boolean; immersive?: boolean
}) => {
  const lyricLines = useLrcSet()
  const wordLines = useLrcWordSet()
  const { line } = useLrcPlay()
  const lyricColors = useLyricColors()
  const { height: winHeight, width: winWidth } = useWindowDimensions()
  const isSmallWindow = winHeight < 700
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()

  const lrcFontSize = usePlayDetailProfileValue('playDetail.vertical.style.lrcFontSize')
  const lyricTextAlign = usePlayDetailProfileValue('playDetail.style.align')
  const isWordLyricEnabled = useSettingValue('player.isEnableWordByWordLyric')
  const shouldShowWordLyric = isWordLyricEnabled || isCurrentWordLyricForced()
  const isLyricBold = useSettingValue('player.isLyricBold')
  const isFoliaSelected = useSettingValue('playDetail.foliaMode') !== 'native'
  const lrcFontSizeValue = lrcFontSize / 10
  const lrcLineHeight = setSpText(lrcFontSizeValue) * 1.3
  const lrcFontWeight = isLyricBold ? ('700' as const) : ('400' as const)
  const hasTranslationLine = !!lyricLines[0]?.extendedLyrics.length
  const estimatedLineHeight =
    lrcLineHeight + (isSmallWindow ? 12 : 20) + (hasTranslationLine ? lrcLineHeight * 0.8 + 5 : 0)
  const estimatedSpaceHeight = (isSmallWindow ? 0.3 : 1) * winWidth
  const liquidGlassOn = useLiquidGlassActive()
  const isShowPlayerOnLyric = usePlayDetailProfileValue('playDetail.isShowPlayerOnLyric')
  const isPlay = useIsPlay()
  const flatListRef = useRef<FlatList>(null)
  const isPauseScrollRef = useRef(true)
  const scrollTimoutRef = useRef<NodeJS.Timeout | null>(null)
  const delayScrollTimeout = useRef<NodeJS.Timeout | null>(null)
  const lineRef = useRef({ line: 0, prevLine: 0 })
  const isFirstSetLrc = useRef(true)
  const activeRef = useRef(active)
  const lineValueRef = useRef(line)
  lineValueRef.current = line
  const [isListReady, setIsListReady] = useState(false)
  const initialScrollIndex = useRef(
    line >= 0 && line < lyricLines.length ? line : undefined
  ).current
  const scrollInfoRef = useRef<NativeSyntheticEvent<NativeScrollEvent>['nativeEvent'] | null>(null)
  const listLayoutInfoRef = useRef<ListLayoutInfo>({
    spaceHeight: estimatedSpaceHeight,
    lineHeights: [],
    prefixOffsets: [],
    avgHeight: estimatedLineHeight,
    fallbackHeight: estimatedLineHeight,
  })
  const scrollCancelRef = useRef<(() => void) | null>(null)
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

  const handleScrollToActive = (index = lineRef.current.line, animated: boolean = false) => {
    if (index < 0) return
    if (!flatListRef.current) return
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
    const infos = listLayoutInfoRef.current
    infos.fallbackHeight = estimatedLineHeight
    recomputeLyricPrefix(infos)
  }, [estimatedLineHeight])

  useEffect(() => {
    listLayoutInfoRef.current.lineHeights = []
    recomputeLyricPrefix(listLayoutInfoRef.current)

    if (isFirstSetLrc.current) {
      isFirstSetLrc.current = false
      lineRef.current.line = lineValueRef.current
      lineRef.current.prevLine = lineRef.current.line
      requestAnimationFrame(() => {
        isPauseScrollRef.current = false
        handleScrollToActive(lineValueRef.current, false)
      })
      return
    }

    lineRef.current.prevLine = 0
    lineRef.current.line = 0
    flatListRef.current?.scrollToOffset({ offset: 0, animated: false })
    if (!lyricLines.length) return
    requestAnimationFrame(() => {
      if (delayScrollTimeout.current) clearTimeout(delayScrollTimeout.current)
      delayScrollTimeout.current = setTimeout(() => {
        handleScrollToActive(0, false)
      }, 100)
    })
  }, [lyricLines])

  useEffect(() => {
    activeRef.current = active
  }, [active])

  useEffect(() => {
    if (line < 0) return
    const isSequential = line - lineRef.current.line === 1
    lineRef.current.prevLine = lineRef.current.line
    lineRef.current.line = line
    if (!activeRef.current) return
    if (!flatListRef.current || isPauseScrollRef.current) return

    handleScrollToActive(line, isSequential)
  }, [line])

  useEffect(() => {
    if (!active) {
      setIsListReady(false)
      return
    }
    setIsListReady(false)
    let cancelled = false
    let lastOffset = -1
    const correct = () => {
      if (cancelled || isPauseScrollRef.current) return
      const infos = listLayoutInfoRef.current
      const index = lineRef.current.line
      const off = infos.prefixOffsets[index] ?? infos.spaceHeight + index * infos.avgHeight
      if (off === lastOffset) return
      lastOffset = off
      handleScrollToActive(index, false)
    }
    let readyTimer: ReturnType<typeof setTimeout> | null = null
    const timers = [100, 350, 700, 1100, 1600].map((d, i) =>
      setTimeout(() => {
        if (cancelled) return
        if (i === 0) isPauseScrollRef.current = false
        correct()
        if (i === 0) {
          readyTimer = setTimeout(() => {
            if (!cancelled) setIsListReady(true)
          }, 120)
        }
        if (i === 4) setIsListReady(true)
      }, d)
    )
    return () => {
      cancelled = true
      timers.forEach(clearTimeout)
      if (readyTimer) clearTimeout(readyTimer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  const handleScrollToIndexFailed: FlatListType['onScrollToIndexFailed'] = (info) => {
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
          wordLines={wordLines}
          nextLineTime={lyricLines[index + 1]?.time ?? Infinity}
          theme={theme}
          fontSize={lrcFontSizeValue}
          lineHeight={lrcLineHeight}
          textAlign={lyricTextAlign}
          fontWeight={lrcFontWeight}
          shouldShowWordLyric={shouldShowWordLyric}
          enablePress={isShowLyricProgressSetting}
          onLayout={handleLineLayout}
          onPress={handleLinePress}
          isSmallWindow={isSmallWindow}
          lyricColors={lyricColors}
        />
      )
    },
    [
      line,
      wordLines,
      lyricLines,
      theme,
      lrcFontSizeValue,
      lrcLineHeight,
      lyricTextAlign,
      lrcFontWeight,
      shouldShowWordLyric,
      isShowLyricProgressSetting,
      handleLineLayout,
      handleLinePress,
      isSmallWindow,
      lyricColors,
    ]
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
      <FoliaSurface direction="vertical" active={foliaActive} canSeek={isShowLyricProgressSetting} immersive={immersive}>
      <FlatList
        data={lyricLines}
        renderItem={renderItem}
        keyExtractor={getkey}
        style={{ flex: 1, marginTop: immersive ? statusBarHeight : 0, opacity: isListReady || isFoliaSelected ? 1 : 0 }}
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
        initialScrollIndex={initialScrollIndex}
        getItemLayout={(_, index) => {
          const infos = listLayoutInfoRef.current
          const offset = infos.prefixOffsets[index] ?? infos.spaceHeight + index * infos.avgHeight
          const length = infos.lineHeights[index] ?? infos.avgHeight
          return { length, offset, index }
        }}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        onScroll={handleScroll}
      />
      </FoliaSurface>
      {!immersive && !isShowPlayerOnLyric && (
        <TouchableOpacity
          style={[
            styles.floatPlayBtn,
            { backgroundColor: liquidGlassOn ? 'transparent' : theme['c-content-background'] },
          ]}
          activeOpacity={0.85}
          onPress={togglePlay}
          accessibilityRole="button"
          accessibilityLabel={isPlay ? '暂停' : '播放'}
        >
          {liquidGlassOn ? (
            <LiquidGlass
              enabled
              radius={32}
              shadowEnabled={false}
              sourceNativeId={PLAY_DETAIL_GLASS_SOURCE_ID}
            />
          ) : null}
          <Icon name={isPlay ? 'pause' : 'play'} color={theme['c-font']} rawSize={26} />
        </TouchableOpacity>
      )}
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  floatPlayBtn: {
    position: 'absolute',
    right: 28,
    bottom: 52,
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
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
