import { memo, useMemo } from 'react'
import { TouchableOpacity } from 'react-native'
import { isCurrentWordLyricForced, useLrcPlay, useLrcSet, useLrcWordSet } from '@/plugins/lyric'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import LyricWord from './LyricWord'
import useLyricColors from '@/utils/hooks/useLyricColors'

const MiniLyric = ({
  onPress,
  style,
  labelPrefix = '',
}: {
  onPress?: () => void
  style?: any
  labelPrefix?: string
}) => {
  const theme = useTheme()
  const { line: activeLine } = useLrcPlay()
  const lyricLines = useLrcSet()
  const wordLines = useLrcWordSet()
  const isWordLyricEnabled = useSettingValue('player.isEnableWordByWordLyric')
  const shouldShowWordLyric = isWordLyricEnabled || isCurrentWordLyricForced()
  const textAlign = usePlayDetailProfileValue('playDetail.style.miniLyricAlign')
  const miniLyricFontSize = usePlayDetailProfileValue('playDetail.style.miniLyricFontSize')

  const { currentLine, translationLine, lineTime, isWordLine, lineTotal } = useMemo(() => {
    if (activeLine < 0 || lyricLines.length <= activeLine) {
      return {
        currentLine: null,
        translationLine: null,
        lineTime: -1,
        isWordLine: false,
        lineTotal: 4000,
      }
    }
    const line = lyricLines[activeLine]
    const words = wordLines[activeLine]
    const wordTotal = words?.length
      ? words[words.length - 1].startTime + words[words.length - 1].time
      : 4000
    const nextLineTime = lyricLines[activeLine + 1]?.time ?? Infinity
    const total = Math.min(wordTotal, nextLineTime - line.time)
    return {
      currentLine: line.text,
      translationLine: line.extendedLyrics.length > 0 ? line.extendedLyrics[0] : null,
      lineTime: line.time,
      isWordLine: shouldShowWordLyric && !!words?.length,
      lineTotal: total > 0 ? total : 4000,
    }
  }, [activeLine, lyricLines, wordLines, shouldShowWordLyric])

  const lyricColors = useLyricColors()
  const activeColor = lyricColors?.active ?? (theme.isDark ? theme['c-font'] : theme['c-primary'])
  const unplayedColor = lyricColors?.wordUnplayed ?? theme['c-300']
  const translationColor = lyricColors?.activeTranslation ?? activeColor
  const placeholderColor = lyricColors?.inactiveTranslation ?? theme['c-font-label']

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} style={[styles.container, style]}>
      {currentLine ? (
        <>
          <LyricWord
            text={currentLine}
            words={isWordLine ? wordLines[activeLine] : null}
            lineTime={lineTime}
            total={lineTotal}
            unplayedColor={unplayedColor}
            playedColor={activeColor}
            isActive={true}
            size={miniLyricFontSize / 10}
            textAlign={textAlign}
            scrollWhenOverflow={true}
            rowLabel={`${labelPrefix}当前行`}
          />
          {translationLine && (
            <LyricWord
              text={translationLine}
              words={isWordLine ? wordLines[activeLine] : null}
              lineTime={lineTime}
              total={lineTotal}
              unplayedColor={unplayedColor}
              playedColor={translationColor}
              isActive={true}
              size={miniLyricFontSize / 10}
              textAlign={textAlign}
              scrollWhenOverflow={true}
              rowLabel={`${labelPrefix}翻译行`}
            />
          )}
        </>
      ) : (
        <Text size={miniLyricFontSize / 10} color={placeholderColor} style={{ textAlign }}>
          ...
        </Text>
      )}
    </TouchableOpacity>
  )
}

const styles = createStyle({
  container: {
    paddingVertical: 10,
    paddingLeft: 20,
    paddingRight: 20,
  },
})

export default memo(MiniLyric)
