import { memo, useMemo, useEffect } from 'react';
import { TouchableOpacity, View } from 'react-native';
import { useLrcPlay, useLrcSet, useLrcWordSet } from '@/plugins/lyric';
import { createStyle } from '@/utils/tools';
import { useTheme } from '@/store/theme/hook';
import Text from '@/components/common/Text';
import { useSettingValue } from '@/store/setting/hook';
import { setSpText } from '@/utils/pixelRatio';
import LyricWord from './LyricWord';

const MiniLyric = ({ onPress, style }: { onPress?: () => void, style?: any }) => {
  const theme = useTheme();
  const { line: activeLine } = useLrcPlay();
  const lyricLines = useLrcSet();
  const wordLines = useLrcWordSet();
  const isWordLyricEnabled = useSettingValue('player.isEnableWordByWordLyric');
  useEffect(() => {
    console.log('[WORD-LYRIC] (迷你) 逐字歌词开关 =', isWordLyricEnabled)
  }, [isWordLyricEnabled]);
  const textAlign = useSettingValue('playDetail.style.miniLyricAlign');
  const lrcFontSize = useSettingValue('playDetail.vertical.style.lrcFontSize');

  const { currentLine, translationLine, lineTime, isWordLine, lineTotal } = useMemo(() => {
    if (activeLine < 0 || lyricLines.length <= activeLine) {
      return { currentLine: null, translationLine: null, lineTime: -1, isWordLine: false, lineTotal: 4000 };
    }
    const line = lyricLines[activeLine];
    const words = wordLines[activeLine];
    // 翻译行无独立逐字时间戳，显式计算"原文逐字行总时长"，让翻译随原文行同步开始/结束。
    const total = words?.length
      ? words[words.length - 1].startTime + words[words.length - 1].time
      : 4000;
    return {
      currentLine: line.text,
      translationLine: line.extendedLyrics.length > 0 ? line.extendedLyrics[0] : null,
      lineTime: line.time,
      isWordLine: isWordLyricEnabled && !!words?.length,
      lineTotal: total,
    };
  }, [activeLine, lyricLines, wordLines, isWordLyricEnabled]);

  const size = lrcFontSize / 16;
  const lineHeight = setSpText(size) * 1.3;

  const activeColor = theme.isDark ? theme['c-font'] : theme['c-primary'];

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
              size={13}
              textAlign={textAlign}
              numberOfLines={1}
            />
          ) : (
            <Text
              size={13}
              color={activeColor}
              style={{ textAlign }}
              numberOfLines={1}
            >
              {currentLine}
            </Text>
          )}
          {translationLine && (
            isWordLine ? (
              <LyricWord
                text={translationLine}
                words={null}
                lineTime={lineTime}
                total={lineTotal}
                unplayedColor={theme['c-300']}
                playedColor={activeColor}
                isActive={true}
                size={13}
                textAlign={textAlign}
                numberOfLines={1}
              />
            ) : (
              <Text
                size={13}
                color={activeColor}
                style={{ textAlign, marginTop: 4 }}
                numberOfLines={1}
              >
                {translationLine}
              </Text>
            )
          )}
        </>
      ) : (
        <Text size={13} color={theme['c-font-label']} style={{ textAlign }}>
          ...
        </Text>
      )}
    </TouchableOpacity>
  );
};

const styles = createStyle({
  container: {
    paddingVertical: 10,
    paddingLeft: 20,
    paddingRight: 20,
    alignItems: 'stretch',
  },
});

export default memo(MiniLyric);
