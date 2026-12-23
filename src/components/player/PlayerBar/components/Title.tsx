import { View } from 'react-native'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { createStyle, formatMusicName } from '@/utils/tools'
// 2026-12-03: 切歌时标题轻微上移淡入（参考 Q-music useTrackChangeAnimation）。
import { useTrackChangeAnimation } from '@/components/player/useTrackChangeAnimation'
import { Animated } from 'react-native'

export default () => {
  const musicInfo = usePlayerMusicInfo()
  const downloadFileName = useSettingValue('download.fileName')
  const castEnabled = useSettingValue('common.xiaoai_cast')
  const theme = useTheme()
  const trackAnimation = useTrackChangeAnimation(musicInfo.id)

  const title = musicInfo.id
    ? musicInfo.singer
      ? formatMusicName(downloadFileName, musicInfo.name, musicInfo.singer)
      : musicInfo.name
    : ''
  return (
    <View style={styles.container}>
      {castEnabled && musicInfo.id ? (
        <View style={styles.castTag}>
          <Text size={9} color="#fff">
            小爱
          </Text>
        </View>
      ) : null}
      <Animated.View style={[styles.titleWrap, trackAnimation]}>
        <Text
          style={styles.title}
          color={
            theme['c-music-bar-font'] || (theme.isDark ? theme['c-font'] : theme['c-font-label'])
          }
          numberOfLines={1}
        >
          {title}
        </Text>
      </Animated.View>
    </View>
  )
}

const styles = createStyle({
  container: {
    width: '100%',
    paddingHorizontal: 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleWrap: {
    flexShrink: 1,
    minWidth: 0,
  },
  title: {
    flexShrink: 1,
  },
  castTag: {
    backgroundColor: '#ff6900',
    borderRadius: 3,
    paddingHorizontal: 3,
    marginRight: 4,
  },
})
