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
const wait = async () => new Promise((resolve) => setTimeout(resolve, 100))

export default () => {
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
  const listLayoutInfoRef = useRef<{ spaceHeight: number; lineHeights: number[] }>({
    spaceHeight: 0,
    lineHeights: [],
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
    listLayoutInfoRef.current.lineHeights = []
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
    lineRef.current.prevLine = lineRef.current.line
    lineRef.current.line = line
    if (!flatListRef.current || isPauseScrollRef.current) return

    if (line - lineRef.current.prevLine != 1) {
      handleScrollToActive()
      return
    }

    handleScrollToActive()
  }, [line])

  const handleScrollToIndexFailed: FlatListType['onScrollToIndexFailed'] = (info) => {
    void wait().then(() => {
      handleScrollToActive(info.index)
    })
  }

  const handleLineLayout = useCallback<LineProps['onLayout']>((lineNum, height) => {
    listLayoutInfoRef.current.lineHeights[lineNum] = height
  }, [])

  const handleSpaceLayout = useCallback(({ nativeEvent }: LayoutChangeEvent) => {
    listLayoutInfoRef.current.spaceHeight = nativeEvent.layout.height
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
        initialNumToRender={Math.max(line + 10, 10)}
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
