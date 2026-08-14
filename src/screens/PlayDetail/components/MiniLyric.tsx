import { memo, useMemo } from 'react'
import { TouchableOpacity } from 'react-native'
import { isCurrentWordLyricForced, useLrcPlay, useLrcSet, useLrcWordSet } from '@/plugins/lyric'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import LyricWord from './LyricWord'

const MiniLyric = ({ onPress, style }: { onPress?: () => void; style?: any }) => {
  const theme = useTheme()
  const { line: activeLine } = useLrcPlay()
  const lyricLines = useLrcSet()
  const wordLines = useLrcWordSet()
  const isWordLyricEnabled = useSettingValue('player.isEnableWordByWordLyric')
  const shouldShowWordLyric = isWordLyricEnabled || isCurrentWordLyricForced()
  const textAlign = useSettingValue('playDetail.style.miniLyricAlign')
  const miniLyricFontSize = useSettingValue('playDetail.style.miniLyricFontSize')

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

  const activeColor = theme.isDark ? theme['c-font'] : theme['c-primary']

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} style={[styles.container, style]}>
      {currentLine ? (
        <>
          {isWordLine ? (
            <LyricWord
              text={currentLine}
              words={wordLines[activeLine]}
              lineTime={lineTime}
              unplayedColor={theme['c-300']}
              playedColor={activeColor}
              isActive={true}
              size={miniLyricFontSize / 10}
              textAlign={textAlign}
            />
          ) : (
            <Text size={miniLyricFontSize / 10} color={activeColor} style={{ textAlign }}>
              {currentLine}
            </Text>
          )}
          {translationLine &&
            (isWordLine ? (
              <LyricWord
                text={translationLine}
                words={null}
                lineTime={lineTime}
                total={lineTotal}
                unplayedColor={theme['c-300']}
                playedColor={activeColor}
                isActive={true}
                size={miniLyricFontSize / 10}
                textAlign={textAlign}
              />
            ) : (
              <Text
                size={miniLyricFontSize / 10}
                color={activeColor}
                style={{ textAlign, marginTop: 4 }}
              >
                {translationLine}
              </Text>
            ))}
        </>
      ) : (
        <Text size={miniLyricFontSize / 10} color={theme['c-font-label']} style={{ textAlign }}>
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
    alignItems: 'flex-start',
  },
})

export default memo(MiniLyric)
