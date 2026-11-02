import { View } from 'react-native'
import { usePlayerMusicInfo } from '@/store/player/hook'
// import { toast } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { createStyle, formatMusicName } from '@/utils/tools'

export default () => {
  // const { t } = useTranslation()
  const musicInfo = usePlayerMusicInfo()
  const downloadFileName = useSettingValue('download.fileName')
  const castEnabled = useSettingValue('common.xiaoai_cast')
  const theme = useTheme()
  // console.log('render title')

  const title = musicInfo.id
    ? musicInfo.singer
      ? formatMusicName(downloadFileName, musicInfo.name, musicInfo.singer)
      : musicInfo.name
    : ''
  // console.log(playMusicInfo)
  return (
    <View style={styles.container}>
      {castEnabled && musicInfo.id ? (
        <View style={styles.castTag}>
          <Text size={9} color="#fff">
            小爱
          </Text>
        </View>
      ) : null}
      <Text
        style={styles.title}
        color={theme['c-music-bar-font'] || (theme.isDark ? theme['c-font'] : theme['c-font-label'])}
        numberOfLines={1}
      >
        {title}
      </Text>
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
