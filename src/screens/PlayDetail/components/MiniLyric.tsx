import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import { Animated, Easing, TouchableOpacity, View } from 'react-native'
import { isCurrentWordLyricForced, useLrcPlay, useLrcSet, useLrcWordSet } from '@/plugins/lyric'
import { createStyle } from '@/utils/tools'
/*
  `setSpText` / `scaleSizeW` 都在 `utils/pixelRatio`，**tools 不导出它们**
  （tools 只是自己 import 来内部用）。2026-11-03 从这里导入得到 undefined，
  运行时 `scaleSizeW is not a function` 直接把播放页打崩。
*/
import { scaleSizeW, setSpText } from '@/utils/pixelRatio'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import LyricWord from './LyricWord'
import useLyricColors from '@/utils/hooks/useLyricColors'

const CONTAINER_PADDING_VERTICAL = 10
const MAX_PREVIEW_LINES = 12

/* Line-change handoff, ported from upstream MusicFree
   (pages/musicDetail/components/content/albumCover/miniLyric.tsx):
   two layers - outgoing line slides out & fades fast, incoming line slides in & fades in late.
   Small travel on purpose: a big slide + dual opacity reads as ghosting. */
const SLIDE_OUT = scaleSizeW(12)
const SLIDE_IN = scaleSizeW(16)
const HANDOFF_TIMING = {
  duration: 260,
  easing: Easing.bezier(0.25, 0.1, 0.25, 1),
}
const SEEK_HANDOFF_TIMING = {
  duration: 140,
  easing: Easing.out(Easing.quad),
}

type MiniRow = {
  index: number
  text: string
  trans: string | null
  active: boolean
}

const MiniLyric = ({
  onPress,
  style,
  labelPrefix = '',
  availableHeight,
}: {
  onPress?: () => void
  style?: any
  labelPrefix?: string
  availableHeight?: number
}) => {
  const theme = useTheme()
  const { line: activeLine } = useLrcPlay()
  const lyricLines = useLrcSet()
  const wordLines = useLrcWordSet()
  const isWordLyricEnabled = useSettingValue('player.isEnableWordByWordLyric')
  const shouldShowWordLyric = isWordLyricEnabled || isCurrentWordLyricForced()
  const textAlign = usePlayDetailProfileValue('playDetail.style.miniLyricAlign')
  const miniLyricFontSize = usePlayDetailProfileValue('playDetail.style.miniLyricFontSize')

  const fontSize = miniLyricFontSize / 10
  const rowLineHeight = Math.ceil(setSpText(fontSize) * 1.45)

  const lyricColors = useLyricColors()
  const activeColor = lyricColors?.active ?? (theme.isDark ? theme['c-font'] : theme['c-primary'])
  const unplayedColor = lyricColors?.wordUnplayed ?? theme['c-300']
  const translationColor = lyricColors?.activeTranslation ?? activeColor
  const placeholderColor = lyricColors?.inactiveTranslation ?? theme['c-font-label']

  /* ---- handoff state (upstream logic, RN Animated instead of Reanimated) ---- */
  const [displayIndex, setDisplayIndex] = useState(activeLine)
  const [outgoingIndex, setOutgoingIndex] = useState<number | null>(null)
  const displayIndexRef = useRef(activeLine)
  const transitionIdRef = useRef(0)
  const transitionRunningRef = useRef(false)
  const handoff = useRef(new Animated.Value(1)).current
  const directionRef = useRef(1)
  const slideMotionRef = useRef(1)

  useEffect(() => {
    const prev = displayIndexRef.current
    if (prev === activeLine) return

    transitionIdRef.current += 1
    const transitionId = transitionIdRef.current
    handoff.stopAnimation()

    // First paint, no current line, or an update before the previous handoff
    // settled: latest state wins without flashing an intermediate line.
    if (
      activeLine < 0 ||
      prev < 0 ||
      !lyricLines[prev] ||
      !lyricLines[activeLine] ||
      transitionRunningRef.current
    ) {
      transitionRunningRef.current = false
      displayIndexRef.current = activeLine
      setOutgoingIndex(null)
      setDisplayIndex(activeLine)
      handoff.setValue(1)
      return
    }

    const delta = activeLine - prev
    directionRef.current = delta >= 0 ? 1 : -1
    slideMotionRef.current = Math.abs(delta) === 1 ? 1 : 0
    transitionRunningRef.current = true
    displayIndexRef.current = activeLine
    setOutgoingIndex(prev)
    setDisplayIndex(activeLine)
    handoff.setValue(0)
    Animated.timing(
      handoff,
      Object.assign(
        { toValue: 1, useNativeDriver: true },
        Math.abs(delta) === 1 ? HANDOFF_TIMING : SEEK_HANDOFF_TIMING,
      ),
    ).start(({ finished }) => {
      if (!finished || transitionId !== transitionIdRef.current) return
      transitionRunningRef.current = false
      setOutgoingIndex(null)
    })
  }, [activeLine, lyricLines, handoff])

  /* ---- rows ---- */
  const rows: MiniRow[] | null = useMemo(() => {
    if (!availableHeight || availableHeight <= 0) return null
    const usable = availableHeight - CONTAINER_PADDING_VERTICAL * 2
    const maxRows = Math.max(1, Math.floor(usable / rowLineHeight))
    const out: MiniRow[] = []
    let usedRows = 0
    for (let i = displayIndex < 0 ? 0 : displayIndex; i < lyricLines.length; i++) {
      if (out.length >= MAX_PREVIEW_LINES) break
      const line = lyricLines[i]
      if (!line) break
      const trans = line.extendedLyrics.length > 0 ? line.extendedLyrics[0] : null
      const need = 1 + (trans ? 1 : 0)
      if (usedRows + need > maxRows) break
      out.push({ index: i, text: line.text, trans, active: i === displayIndex })
      usedRows += need
    }
    return out
  }, [availableHeight, rowLineHeight, displayIndex, lyricLines])

  const timingFor = (index: number) => {
    const line = lyricLines[index]
    const words = wordLines[index]
    const wordTotal = words?.length
      ? words[words.length - 1].startTime + words[words.length - 1].time
      : 4000
    const nextTime = lyricLines[index + 1]?.time ?? Infinity
    const total = Math.min(wordTotal, nextTime - line?.time ?? 4000)
    return { lineTime: line?.time ?? 0, total: total > 0 ? total : 4000 }
  }

  const outgoingStyle = {
    opacity: handoff.interpolate({
      inputRange: [0, 0.4, 1],
      outputRange: [1, 0, 0],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: Animated.multiply(
          -directionRef.current * slideMotionRef.current,
          handoff.interpolate({
            inputRange: [0, 0.4, 1],
            outputRange: [0, SLIDE_OUT, SLIDE_OUT],
            extrapolate: 'clamp',
          }),
        ),
      },
    ],
  }

  const incomingStyle = {
    opacity: handoff.interpolate({
      inputRange: [0, 0.25, 0.8, 1],
      outputRange: [0, 0, 1, 1],
      extrapolate: 'clamp',
    }),
    transform: [
      {
        translateY: Animated.multiply(
          directionRef.current * slideMotionRef.current,
          handoff.interpolate({
            inputRange: [0, 0.25, 1],
            outputRange: [SLIDE_IN, SLIDE_IN, 0],
            extrapolate: 'clamp',
          }),
        ),
      },
    ],
  }

  const renderLine = (index: number, opts: { karaoke: boolean; dim: boolean }) => {
    const line = lyricLines[index]
    if (!line) return null
    const trans = line.extendedLyrics.length > 0 ? line.extendedLyrics[0] : null
    const words = shouldShowWordLyric ? wordLines[index] : null
    const timing = timingFor(index)
    if (opts.karaoke) {
      return (
        <Fragment key={`g-${index}`}>
          <LyricWord
            text={line.text}
            words={words}
            lineTime={timing.lineTime}
            total={timing.total}
            unplayedColor={unplayedColor}
            playedColor={activeColor}
            isActive={true}
            size={fontSize}
            textAlign={textAlign}
            scrollWhenOverflow={true}
            numberOfLines={1}
            lineHeight={rowLineHeight}
            rowLabel={`${labelPrefix}当前行`}
          />
          {trans ? (
            <LyricWord
              text={trans}
              words={words}
              lineTime={timing.lineTime}
              total={timing.total}
              unplayedColor={unplayedColor}
              playedColor={translationColor}
              isActive={true}
              size={fontSize}
              textAlign={textAlign}
              scrollWhenOverflow={true}
              numberOfLines={1}
              lineHeight={rowLineHeight}
              rowLabel={`${labelPrefix}翻译行`}
            />
          ) : null}
        </Fragment>
      )
    }
    return (
      <Fragment key={`g-${index}`}>
        <Text
          numberOfLines={1}
          size={fontSize}
          color={opts.dim ? placeholderColor : unplayedColor}
          style={{ textAlign, lineHeight: rowLineHeight }}
        >
          {line.text}
        </Text>
        {trans ? (
          <Text
            numberOfLines={1}
            size={fontSize}
            color={placeholderColor}
            style={{ textAlign, lineHeight: rowLineHeight, opacity: 0.8 }}
          >
            {trans}
          </Text>
        ) : null}
      </Fragment>
    )
  }

  const previewRows = (rows ?? []).filter((r) => r.index !== displayIndex && r.index > displayIndex)
  const outgoingLyric = outgoingIndex != null ? lyricLines[outgoingIndex] : null
  const hasContent = (rows ? rows.length > 0 : !!lyricLines[displayIndex]) || outgoingLyric != null

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[styles.container, style, availableHeight ? { minHeight: availableHeight } : null]}
    >
      {hasContent ? (
        <View style={styles.stage}>
          {outgoingIndex != null && outgoingLyric ? (
            <Animated.View pointerEvents="none" style={[styles.layer, outgoingStyle]}>
              {renderLine(outgoingIndex, { karaoke: false, dim: true })}
            </Animated.View>
          ) : null}
          <Animated.View style={incomingStyle}>
            {renderLine(displayIndex, { karaoke: true, dim: false })}
            {previewRows.map((row) => (
              <Fragment key={`p-${row.index}`}>
                {renderLine(row.index, { karaoke: false, dim: true })}
              </Fragment>
            ))}
          </Animated.View>
        </View>
      ) : (
        <Text size={fontSize} color={placeholderColor} style={{ textAlign }}>
          ...
        </Text>
      )}
    </TouchableOpacity>
  )
}

const styles = createStyle({
  container: {
    paddingVertical: CONTAINER_PADDING_VERTICAL,
    paddingLeft: 20,
    paddingRight: 20,
    overflow: 'hidden',
  },
  stage: {
    position: 'relative',
  },
  layer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
  },
})

export default memo(MiniLyric)
