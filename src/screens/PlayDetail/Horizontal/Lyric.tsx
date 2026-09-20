import { memo, useMemo, useEffect, useRef, useCallback } from 'react'
import {
  View,
  FlatList,
  type FlatListProps,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
  type LayoutChangeEvent,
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
// 歌词字号 / 对齐 / 进度条开关都是「四套独立配置」字段（按 样式×方向 分档）。
// 必须用 usePlayDetailProfileValue：useSettingValue 把值缓存在 useState 里、要等延迟的
// configUpdated 才刷新，旋转后新方向首帧会读到上一个方向的值并上屏。
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import { AnimatedColorText } from '@/components/common/Text'
import { setSpText } from '@/utils/pixelRatio'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import PlayLine, { type PlayLineType } from '../components/PlayLine'
import LyricWord from '../components/LyricWord'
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
  lyricColors?: LyricColors | null
}
const LrcLine = memo(
  ({ line, lineNum, activeLine, onLayout, onPress, lyricColors }: LineProps) => {
    const theme = useTheme()
    const lrcFontSize = usePlayDetailProfileValue('playDetail.horizontal.style.lrcFontSize')
    const textAlign = usePlayDetailProfileValue('playDetail.style.align')
    const isActive = activeLine == lineNum
    const isPlayed = lineNum < activeLine
    const size = lrcFontSize / 10
    const lineHeight = setSpText(size) * 1.3

    const colors = useMemo(() => {
      // 跟随背景反色：颜色本身已带 alpha，不再叠 opacity
      if (lyricColors) {
        return isActive
          ? ([lyricColors.active, lyricColors.activeTranslation, 1] as const)
          : ([lyricColors.inactive, lyricColors.inactiveTranslation, 1] as const)
      }
      return isActive
        ? ([theme['c-primary'], theme['c-primary-alpha-200'], 1] as const)
        : ([theme['c-350'], theme['c-300'], 0.8] as const)
    }, [isActive, theme, lyricColors])

    const isWordLyricEnabled = useSettingValue('player.isEnableWordByWordLyric')
    const wordLines = useLrcWordSet()
    const shouldShowWordLyric = isWordLyricEnabled || isCurrentWordLyricForced()
    const hasWordData = shouldShowWordLyric && !!wordLines[lineNum]?.length
    // 歌词加粗（player.isLyricBold）：开启后所有行（含翻译行）统一加粗
    const isLyricBold = useSettingValue('player.isLyricBold')
    // 逐字模式下的行 + 翻译行：原本只有当前行加粗
    const activeOnlyWeight = isLyricBold || (isActive && !hasWordData) ? 'bold' : 'normal'
    // 非逐字模式下的原文行：已播行原本也加粗
    const playedWeight = isLyricBold || ((isPlayed || isActive) && !hasWordData) ? 'bold' : 'normal'
    const wordPlayedColor = colors[0]
    const wordUnplayedColor = lyricColors?.wordUnplayed ?? theme['c-350']
    // 翻译行无独立逐字时间戳，显式计算"原文逐字行总时长"，让翻译与原文逐字行同步开始/结束。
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
    return (
      <TouchableOpacity activeOpacity={0.7} onPress={handlePress}>
        <View style={styles.line} onLayout={handleLayout}>
          {shouldShowWordLyric && wordLines[lineNum]?.length ? (
            <LyricWord
              text={line.text}
              words={wordLines[lineNum]}
              lineTime={line.time}
              total={lineTotal > 0 ? lineTotal : 4000}
              unplayedColor={wordUnplayedColor}
              playedColor={wordPlayedColor}
              isActive={isActive}
              size={size}
              textAlign={textAlign}
              fontWeight={activeOnlyWeight}
              lineHeight={lineHeight}
            />
          ) : (
            <AnimatedColorText
              style={{
                ...styles.lineText,
                textAlign,
                lineHeight,
                fontWeight: playedWeight,
              }}
              textBreakStrategy="simple"
              color={colors[0]}
              opacity={colors[2]}
              size={size}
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
                fontWeight={activeOnlyWeight}
                lineHeight={lineHeight * 0.8}
              />
            ) : (
              <AnimatedColorText
                key={index}
                style={{
                  ...styles.lineTranslationText,
                  textAlign,
                  lineHeight: lineHeight * 0.8,
                  fontWeight: activeOnlyWeight,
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
const wait = async () => new Promise((resolve) => setTimeout(resolve, 100))

export default () => {
  const lyricLines = useLrcSet()
  const { line } = useLrcPlay()
  // 取一次、整列表共用：每行各调一次会挂 N 个订阅（换歌时 N 次 setState）
  const lyricColors = useLyricColors(useBgPic())
  const flatListRef = useRef<FlatList>(null)
  const playLineRef = useRef<PlayLineType>(null)
  const isPauseScrollRef = useRef(true)
  const scrollTimoutRef = useRef<NodeJS.Timeout | null>(null)
  const delayScrollTimeout = useRef<NodeJS.Timeout | null>(null)
  const lineRef = useRef({ line: 0, prevLine: 0 })
  const isFirstSetLrc = useRef(true)
  const scrollInfoRef = useRef<NativeSyntheticEvent<NativeScrollEvent>['nativeEvent'] | null>(null)
  const listLayoutInfoRef = useRef<{ spaceHeight: number; lineHeights: number[] }>({
    spaceHeight: 0,
    lineHeights: [],
  })
  const scrollCancelRef = useRef<(() => void) | null>(null)
  const isShowLyricProgressSetting = usePlayDetailProfileValue('playDetail.isShowLyricProgressSetting')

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
              settingState.setting['playDetail.horizontal.style.lrcFontSize']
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
            newSize = Math.max(100, Math.min(newSize, 300))

            // 手势过程中不写 store，避免每帧触发全组件树重渲染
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
              settingState.setting['playDetail.horizontal.style.lrcFontSize'] !== newSize
            ) {
              updateSetting({ 'playDetail.horizontal.style.lrcFontSize': newSize })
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

  // useLock()
  // const [imgUrl, setImgUrl] = useState(null)
  // const theme = useGetter('common', 'theme')
  // const { onLayout, ...layout } = useLayout()

  // useEffect(() => {
  //   const url = playMusicInfo ? playMusicInfo.musicInfo.img : null
  //   if (imgUrl == url) return
  //   setImgUrl(url)
  //
  // }, [playMusicInfo])

  // const imgWidth = useMemo(() => layout.width * 0.75, [layout.width])
  const handleScrollToActive = (index = lineRef.current.line) => {
    if (index < 0) return
    if (flatListRef.current) {
      if (scrollInfoRef.current && lineRef.current.line - lineRef.current.prevLine == 1) {
        let offset = listLayoutInfoRef.current.spaceHeight
        for (let line = 0; line < index; line++) {
          offset += listLayoutInfoRef.current.lineHeights[line]
        }
        offset += (listLayoutInfoRef.current.lineHeights[line] ?? 0) / 2
        const targetOffset = offset - scrollInfoRef.current.layoutMeasurement.height * 0.42
        // 用原生动画滚动替代 setTimeout 轮询，减少 JS 线程开销
        try {
          flatListRef.current.scrollToOffset({ offset: targetOffset, animated: true })
        } catch {}
      } else {
        if (scrollCancelRef.current) {
          scrollCancelRef.current()
          scrollCancelRef.current = null
        }
        try {
          flatListRef.current.scrollToIndex({
            index,
            animated: true,
            viewPosition: 0.42,
          })
        } catch {}
      }
    }
  }

  const handleScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollInfoRef.current = nativeEvent
    if (isPauseScrollRef.current) {
      playLineRef.current?.updateScrollInfo(nativeEvent)
    }
  }
  const handleScrollBeginDrag = () => {
    isPauseScrollRef.current = true
    playLineRef.current?.setVisible(true)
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
      playLineRef.current?.setVisible(false)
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
    // linesRef.current = lyricLines
    listLayoutInfoRef.current.lineHeights = []
    lineRef.current.prevLine = 0
    lineRef.current.line = 0
    if (!flatListRef.current) return
    flatListRef.current.scrollToOffset({
      offset: 0,
      animated: false,
    })
    if (!lyricLines.length) return
    playLineRef.current?.updateLyricLines(lyricLines)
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
    lineRef.current.prevLine = lineRef.current.line
    lineRef.current.line = line
    if (!flatListRef.current || isPauseScrollRef.current) return

    if (line - lineRef.current.prevLine != 1) {
      handleScrollToActive()
      return
    }

    handleScrollToActive()
  }, [line])

  useEffect(() => {
    requestAnimationFrame(() => {
      playLineRef.current?.updateLayoutInfo(listLayoutInfoRef.current)
      playLineRef.current?.updateLyricLines(lyricLines)
    })
  }, [isShowLyricProgressSetting])

  const handleScrollToIndexFailed: FlatListType['onScrollToIndexFailed'] = (info) => {
    void wait().then(() => {
      handleScrollToActive(info.index)
    })
  }

  const handleLineLayout = useCallback<LineProps['onLayout']>((lineNum, height) => {
    listLayoutInfoRef.current.lineHeights[lineNum] = height
    playLineRef.current?.updateLayoutInfo(listLayoutInfoRef.current)
  }, [])

  const handleSpaceLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    listLayoutInfoRef.current.spaceHeight = nativeEvent.layout.height
    playLineRef.current?.updateLayoutInfo(listLayoutInfoRef.current)
  }, [])

  const handlePlayLine = useCallback((time: number) => {
    playLineRef.current?.setVisible(false)
    global.app_event.setProgress(time)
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
          lyricColors={lyricColors}
        />
      )
    },
    [line, handleLineLayout, handleLinePress, lyricColors]
  )
  const getkey: FlatListType['keyExtractor'] = (item, index) => `${index}${item.text}`

  const spaceComponent = useMemo(
    () => <View style={styles.space} onLayout={handleSpaceLayout}></View>,
    [handleSpaceLayout]
  )

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      <FlatList
        data={lyricLines}
        renderItem={renderItem}
        keyExtractor={getkey}
        style={{ flex: 1 }}
        ref={flatListRef}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={spaceComponent}
        ListFooterComponent={spaceComponent}
        onScrollBeginDrag={handleScrollBeginDrag}
        onScrollEndDrag={onScrollEndDrag}
        fadingEdgeLength={100}
        initialNumToRender={Math.max(line + 10, 10)}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        onScroll={handleScroll}
      />
      {isShowLyricProgressSetting ? (
        <PlayLine ref={playLineRef} onPlayLine={handlePlayLine} />
      ) : null}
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
