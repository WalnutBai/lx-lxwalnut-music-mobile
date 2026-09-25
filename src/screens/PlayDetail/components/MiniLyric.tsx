import { memo, useMemo, useEffect } from 'react'
import { TouchableOpacity } from 'react-native'
import { isCurrentWordLyricForced, useLrcPlay, useLrcSet, useLrcWordSet } from '@/plugins/lyric'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayDetailProfileValue } from '../usePlayDetailProfileValue'
import LyricWord from './LyricWord'

const MiniLyric = ({ onPress, style }: { onPress?: () => void; style?: any }) => {
  const theme = useTheme()
  const { line: activeLine } = useLrcPlay()
  const lyricLines = useLrcSet()
  const wordLines = useLrcWordSet()
  const isWordLyricEnabled = useSettingValue('player.isEnableWordByWordLyric')
  const shouldShowWordLyric = isWordLyricEnabled || isCurrentWordLyricForced()
  // 这两项属于「四套独立配置」，必须走档案读取：扁平值是派生值，
  // 旋转后要等被动 effect + 延迟的 configUpdated 才刷新，直接读会闪上一方向的值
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

  const activeColor = theme.isDark ? theme['c-font'] : theme['c-primary']

  // 输入诊断：确认 MiniLyric 收到的「当前行 / 翻译行」是否都有值、走哪条分支。
  // 若 [mini] 翻译=空 出现，说明 line.extendedLyrics[0] 为空 → 翻译数据缺失（非渲染 bug）。
  // 注意：isWordLine 表示「本行有逐字数据且开关开」，直接驱动当前行是否传 words（Skia 逐字）。
  useEffect(() => {
    if (activeLine < 0) return
    console.log('[mini] 输入', JSON.stringify({
      activeLine,
      currentLine: (currentLine ?? '').slice(0, 20),
      translationLine: (translationLine ?? '').slice(0, 20),
      hasTranslation: !!translationLine,
      isWordLine,
      lineTime,
      lineTotal,
    }))
  }, [activeLine, currentLine, translationLine, isWordLine, lineTime, lineTotal])

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} style={[styles.container, style]}>
      {currentLine ? (
        <>
          {/* 迷你歌词条逐字策略与主歌词页同源：本行有逐字数据且开关开 → 传真实 words
              走 Skia 真逐字（腾讯等支持逐字的平台正常跳字）；没有逐字数据 → words=null
              普通静态渲染，绝不做推进式扫色（无时间轴的推进=假渲染，用户已否决）。
              ⚠️ 不能硬写 words=null：那会把支持逐字的平台也判成不支持（用户实测腾讯在
              迷你条里不跳字、歌词页却正常）。逐字行同样享受跑马灯：超宽时整行随进度滚动，
              逐字高亮在 Skia 画布内独立推进，两者互不干扰。 */}
          <LyricWord
            text={currentLine}
            words={isWordLine ? wordLines[activeLine] : null}
            lineTime={lineTime}
            total={lineTotal}
            unplayedColor={theme['c-300']}
            playedColor={activeColor}
            isActive={true}
            size={miniLyricFontSize / 10}
            textAlign={textAlign}
            scrollWhenOverflow={true}
            rowLabel="当前行"
          />
          {translationLine && (
            <LyricWord
              text={translationLine}
              // 翻译行与歌词页同源（Vertical/Lyric.tsx 也把主行 words 传给翻译行）：
              // 字符对齐守卫不过 → 回退 LineWord 按行时长线性同步扫色，两界面动效一致。
              words={isWordLine ? wordLines[activeLine] : null}
              lineTime={lineTime}
              total={lineTotal}
              unplayedColor={theme['c-300']}
              playedColor={activeColor}
              isActive={true}
              size={miniLyricFontSize / 10}
              textAlign={textAlign}
              scrollWhenOverflow={true}
              rowLabel="翻译行"
            />
          )}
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
  },
})

export default memo(MiniLyric)
